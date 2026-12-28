import "server-only";

import { AccessDenied } from "./productionAccess";

import {
  isPreviewJob,
  checkPreviewWorker
} from "./previewWorkerAccess";

import {
  createHash,
  randomBytes,
  timingSafeEqual
} from "node:crypto";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import { enabled } from "./engineQueue";

import { environment } from "./projectFinance";

const hash = (text: string) =>
  createHash("sha256")
    .update(text)
    .digest("hex");

export const valid = (
  id: unknown
): id is string =>
  typeof id === "string" &&
  /^[a-f0-9]{64}$/.test(id);

export const productId = (
  job: string
) => hash("website-demo-v1:" + job);

// Verify the product connection and determine
// whether the requested access is authorised.

async function verified(
  db: Firestore,
  tx: Transaction,
  id: string,
  allowPreview: boolean,
  secret?: string
) {
  if (!valid(id)) return null;

  const ref = db
    .collection("coreProductLinks")
    .doc(id);

  const link = (await tx.get(ref)).data();

  if (
    !link ||
    link.paused !== false ||
    link.protocol !== 1 ||
    link.permission !== "directory" ||
    productId(link.job) !== id ||
    !["test", "live"].includes(link.mode)
  ) {
    return null;
  }

  if (
    secret !== undefined &&
    (
      !valid(secret) ||
      !valid(link.keyHash) ||
      !timingSafeEqual(
        Buffer.from(hash(secret)),
        Buffer.from(link.keyHash)
      )
    )
  ) {
    return null;
  }

  const at = Date.now();

  const fresh =
    !Number.isSafeInteger(link.windowStart) ||
    at - link.windowStart >= 60000;

  // Limit connector requests to twelve
  // per minute for each active product key.

  if (
    secret !== undefined &&
    !fresh &&
    link.hits >= 12
  ) {
    if (
      !link.throttled ||
      link.throttled < link.windowStart
    ) {
      tx.update(ref, {
        throttled: at
      });
    }

    return {
      limited: true
    } as const;
  }

  const job = db
    .collection("coreBuildJobs")
    .doc(link.job);

  const [
    j,
    purchase,
    agreement,
    platform,
    engines,
    task
  ] = await tx.getAll(
    job,

    db.collection("appBuilderPurchases")
      .doc(link.project),

    db.collection("coreAgreements")
      .doc(link.job),

    db.doc("settings/platform"),

    db.doc("settings/coreEngines"),

    job.collection("tasks")
      .doc("packageDemo")
  );

  const scope = j.get("scope");

  const pack = j.get(
    "workflow.receipts.packageDemo"
  );

  // Both previews and purchased websites must
  // have successfully completed packaging.

  if (
    !enabled(engines.data() ?? {}, "website") ||
    platform.get("maintenance") === true ||
    platform.get("demosPaused") === true ||
    j.get("status") !== "completed" ||
    j.get("engine") !== "website" ||
    scope?.delivery !== "demo" ||
    scope.quoteId !== link.job ||
    scope.owner !== link.owner ||
    scope.project !== link.project ||
    scope.mode !== link.mode ||
    j.get("workflow.receipts.assistant") !==
      link.assistant ||
    j.get("workflow.receipts.generate") !==
      link.source ||
    !/^checked-v1-[a-f0-9]{64}$/.test(
      j.get("workflow.receipts.tests")
    ) ||
    typeof pack !== "string" ||
    !pack ||
    task.get("status") !== "completed" ||
    task.get("receipt") !== pack ||
    (
      secret !== undefined &&
      link.pack !== pack
    )
  ) {
    return null;
  }

  // Only explicitly permitted directory operations
  // may use pre-payment preview authorisation.

  if (isPreviewJob(j)) {
    if (!allowPreview) {
      return null;
    }

    try {
      await checkPreviewWorker(db, tx, j);
    } catch (error) {
      if (error instanceof AccessDenied) {
        return null;
      }

      throw error;
    }
  } else if (
    purchase.get("ownerUid") !== link.owner ||
    purchase.get("quoteId") !== link.job ||
    environment(
      purchase.get("mode"),
      purchase.get("status")
    ) !== link.mode ||
    agreement.get("owner") !== link.owner ||
    agreement.get("receipt.project") !== link.project ||
    agreement.get("terms.mode") !== link.mode ||
    agreement.get("terms.id") !== link.job ||
    agreement.get("paymentStatus") !==
      (
        link.mode === "test"
          ? "test_only"
          : "verified"
      )
  ) {
    return null;
  }

  // Record authorised product directory activity.

  if (secret !== undefined) {
    tx.update(ref, {
      lastContact: at,

      windowStart: fresh
        ? at
        : link.windowStart,

      hits: fresh
        ? 1
        : link.hits + 1
    });
  }

  return {
    limited: false,
    ref,
    link,
    pack
  } as const;
}

// Called only by the trusted deployment worker
// after successful product packaging.

export async function issueProductKey(
  db: Firestore,
  job: string,
  pack: string,
  version: number
) {
  const id = productId(job);

  const secret = randomBytes(32)
    .toString("hex");

  return db.runTransaction(async (tx) => {
    const result = await verified(
      db,
      tx,
      id,
      true
    );

    if (
      !result ||
      result.limited ||
      result.pack !== pack ||
      result.link.version !== version ||
      result.link.job !== job
    ) {
      throw Error(
        "Product unavailable or changed"
      );
    }

    const at = Date.now();

    tx.update(result.ref, {
      keyHash: hash(secret),

      version: version + 1,

      pack,

      updated: at,

      hits: 0,

      windowStart: at,

      lastContact: null,

      throttled: null
    });

    tx.create(
      result.ref
        .collection("events")
        .doc(String(version + 1)),
      {
        action: "issue",

        at,

        actor: "deployment-worker",

        pack
      }
    );

    return {
      id,

      secret,

      release: hash(pack),

      pages: result.link.pages,

      protocol: 1
    };
  });
}

// Public product directory access.
// Product credentials grant directory access only.

export async function directory(
  db: Firestore,
  id: string,
  secret: string
) {
  if (!valid(secret)) return null;

  return db.runTransaction(async (tx) => {
    const result = await verified(
      db,
      tx,
      id,
      true,
      secret
    );

    if (!result) return null;

    if (result.limited) {
      return result;
    }

    const { link } = result;

    return {
      protocol: 1,

      product: id,

      release: hash(result.pack),

      pages: link.pages.map(
        (p: {
          title: string;
          path: string;
        }) => ({
          title: p.title,
          path: p.path
        })
      )
    };
  });
}

// Private customer access.
// The owner UID must originate from a verified
// StockAI-Pro customer session.
//
// Pre-payment preview permission cannot authorise
// private purchased-product operations.

export async function ownerProduct(
  db: Firestore,
  tx: Transaction,
  id: string,
  owner: string
) {
  const result = await verified(
    db,
    tx,
    id,
    false
  );

  if (!result || result.limited) {
    return null;
  }

  const { link, pack } = result;

  if (
    link.owner !== owner ||
    !valid(link.keyHash) ||
    link.pack !== pack ||
    !Number.isSafeInteger(link.version) ||
    link.version < 1
  ) {
    return null;
  }

  const [
    customer,
    user
  ] = await tx.getAll(
    db.collection("customers")
      .doc(owner),

    db.collection("users")
      .doc(owner)
  );

  if (
    !customer.exists ||
    user.get("role") !== "customer"
  ) {
    return null;
  }

  return {
    owner,

    project: String(link.project),

    mode: String(link.mode),

    version: Number(link.version),

    release: hash(pack),

    pages: link.pages.map(
      (p: {
        title: string;
        path: string;
      }) => ({
        title: p.title,
        path: p.path
      })
    ) as {
      title: string;
      path: string;
    }[]
  };
}
