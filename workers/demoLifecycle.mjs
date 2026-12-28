import { randomUUID } from "node:crypto";

import {
  setTimeout as wait
} from "node:timers/promises";

import { startDemo } from "./demoHost.mjs";

import {
  customerPreviewAccess
} from "../src/lib/previewAccess.mjs";

import {
  stageRevision,
  loadRevision
} from "./revisionHosting.mjs";

import {
  activateRevision
} from "./revisionDelivery.mjs";

/* ==========================================
   STOCKAI CORE
   WEBSITE HOSTING LIFECYCLE
   ========================================== */

export const previews = new Map();

export async function hostOne(
  db,
  mode,
  image,
  signal,
  api,
  launch = startDemo
) {
  signal.throwIfAborted();

  if (!["test", "live"].includes(mode)) {
    throw Error("Invalid mode");
  }

  /* ========================================
     REGISTER APPROVED WEBSITE REVISIONS
     ======================================== */

  try {
    await stageRevision(db, mode, api);
  } catch {
    console.warn("Revision staging unavailable");
  }

  const queue = db
    .collection("coreDemoDeployments")
    .where("mode", "==", mode);

  const lease = randomUUID();

  /* ========================================
     VERIFY PLATFORM OPERATING STATUS
     ======================================== */

  async function paused(tx) {
    const [
      flags,
      platform
    ] = await tx.getAll(
      db.doc("settings/coreEngines"),
      db.doc("settings/platform")
    );

    return (
      !api.enabled(
        flags.data() ?? {},
        "website"
      ) ||
      platform.get("maintenance") === true ||
      platform.get("demosPaused") === true
    );
  }

  /* ========================================
     CLAIM AVAILABLE HOSTING JOB
     ======================================== */

  const claim = await db.runTransaction(
    async (tx) => {
      if (
        (await paused(tx)) ||
        signal.aborted
      ) {
        return "paused";
      }

      const now = Date.now();

      /* Recover interrupted hosting jobs */

      const old = await tx.get(
        queue
          .where(
            "status",
            "in",
            ["starting", "hosting"]
          )
          .where("leaseUntil", "<=", now)
          .orderBy("leaseUntil")
          .limit(1)
      );

      /* Retrieve verified website package */

      const batch = old.empty
        ? await tx.get(
            queue
              .where("status", "==", "verified")
              .orderBy("verifiedAt")
              .limit(1)
          )
        : old;

      const row = batch.docs[0];

      if (!row) {
        return "idle";
      }

      const slot = row.data();

      const {
        job,
        owner,
        project,
        receipt,
        hostAttempts: n = 0
      } = slot;

      /* Verify release identity and retry limit */

      if (
        !api.validId(job) ||
        !api.safeId(owner) ||
        !api.safeId(project) ||
        receipt !== row.id ||
        !/^package-v1-[a-f0-9]{64}$/.test(receipt) ||
        !Number.isSafeInteger(n) ||
        n < 0 ||
        n >= 3
      ) {
        tx.update(row.ref, {
          status: "hosting_failed",
          updated: now,
          lease: null,
          leaseUntil: null,
          reason:
            "Invalid deployment or hosting retry limit"
        });

        return "hosting_failed";
      }

      /* Reserve hosting capacity */

      tx.update(row.ref, {
        status: "starting",
        hostAttempts: n + 1,
        lease,
        leaseUntil: now + 240000,
        updated: now,
        reason: null
      });

      return {
        ref: row.ref,
        slot,
        attempt: n + 1
      };
    }
  );

  if (typeof claim === "string") {
    return claim;
  }

  const {
    ref,
    slot,
    attempt
  } = claim;

  const {
    job,
    owner,
    project,
    receipt,
    revisionId,
    candidateId,
    digest
  } = slot;

  const revised = revisionId !== undefined;

  const source = db.doc(
    "coreBuildJobs/" + job
  );

  let host;
  let expires;
  let deadline;

  /* ========================================
     MAINTAIN ACTIVE HOSTING AUTHORITY
     ======================================== */

  async function update(failed = false) {
    return db.runTransaction(async (tx) => {
      const row = await tx.get(ref);

      const stopped = await paused(tx);

      const active = await customerPreviewAccess(
        db,
        tx,
        job,
        owner
      );

      const now = Date.now();

      /* Prevent stale hosting workers */

      if (
        row.get("lease") !== lease ||

        !(row.get("leaseUntil") > now) ||

        !["starting", "hosting"].includes(
          row.get("status")
        ) ||

        [
          "receipt",
          "mode",
          "job",
          "owner",
          "project",
          "revisionId",
          "candidateId",
          "digest"
        ].some(
          (field) =>
            row.get(field) !== slot[field]
        )
      ) {
        return "stale";
      }

      /* Release hosting capacity */

      function release(status, extra = {}) {
        tx.update(ref, {
          status,
          updated: now,
          lease: null,
          leaseUntil: null,
          expires: null,
          ...extra
        });

        return status;
      }

      /* Platform pause or shutdown */

      if (stopped || signal.aborted) {
        return release("verified", {
          hostAttempts: attempt - 1
        });
      }

      /* Expire authorised pre-payment previews */

      if (
        Number.isSafeInteger(deadline) &&
        now >= deadline
      ) {
        return release("expired");
      }

      /* Automatic hosting retries */

      if (failed) {
        return release(
          attempt >= 3
            ? "hosting_failed"
            : "verified",
          {
            reason:
              "Preview launch or health check failed"
          }
        );
      }

      /* Verify active website version */

      if (
        !active ||
        active.mode !== mode ||
        active.project !== project ||
        active.receipt !== receipt ||
        active.lease !== lease
      ) {
        return release("hosting_failed", {
          reason: "Deployment authority changed"
        });
      }

      /* Expire completed preview */

      if (
        now >= expires ||
        !Number.isSafeInteger(expires)
      ) {
        return release("expired");
      }

      /* Renew active hosting lease */

      tx.update(ref, {
        status: "hosting",
        updated: now,
        expires,
        leaseUntil: Math.min(
          expires + 30000,
          now + 90000
        )
      });

      return "hosting";
    });
  }

  /* ========================================
     LOAD AND START WEBSITE
     ======================================== */

  try {
    let snapshot;

    if (revised) {
      /* Revised website package */

      snapshot = await loadRevision(
        db,
        slot,
        image
      );
    } else {
      /* Original website package */

      const files = await api.readDemoPackage(
        db,
        job,
        {
          owner,
          project,
          mode
        },
        receipt
      );

      const manifest = await source
        .collection("artifacts")
        .doc("package-v1")
        .get();

      if (
        manifest.get("receipt") !== receipt
      ) {
        throw Error("Package changed");
      }

      snapshot = {
        base: manifest.get("base"),
        digest: manifest.get("digest"),
        files
      };
    }

    signal.throwIfAborted();

    /* ======================================
       VERIFY HOSTING RESERVATION
       ====================================== */

    const [
      current,
      build
    ] = await Promise.all([
      ref.get(),
      source.get()
    ]);

    deadline = build.get("previewExpires");

    const marked =
      deadline !== undefined ||
      build.get("previewDigest") !== undefined;

    if (
      marked &&
      (
        !Number.isSafeInteger(deadline) ||
        deadline <= Date.now()
      )
    ) {
      return await update();
    }

    if (
      current.get("lease") !== lease ||
      current.get("leaseUntil") <
        Date.now() + 160000
    ) {
      return "stale";
    }

    /* ======================================
       START ISOLATED WEBSITE HOST
       ====================================== */

    host = await launch(
      image,
      snapshot,
      signal
    );

    /* Maximum thirty-minute hosting session.
       Pre-payment sessions must also respect
       the authorised preview deadline. */

    expires = Math.min(
      Date.now() + 1800000,
      marked ? deadline : Infinity
    );

    /* ======================================
       ACTIVATE SUCCESSFUL WEBSITE REVISION
       ====================================== */

    if (revised) {
      const result = await activateRevision(
        db,
        {
          id: revisionId,
          candidateId,
          digest,
          mode,
          lease,
          expires
        },
        host,
        signal
      );

      if (
        ![
          "delivered",
          "already_delivered"
        ].includes(result)
      ) {
        throw Error(result);
      }
    }

    /* ======================================
       MAINTAIN WEBSITE AVAILABILITY
       ====================================== */

    while (true) {
      if (host.closed) {
        throw Error("Host stopped");
      }

      const status = await update();

      if (status !== "hosting") {
        return status;
      }

      /* Register active preview */

      previews.set(receipt, {
        owner,
        project,
        mode,
        lease,
        expires,
        host
      });

      /* Continuous health monitoring */

      await wait(
        Math.min(
          30000,
          Math.max(
            0,
            expires - Date.now()
          )
        ),
        undefined,
        {
          signal
        }
      );

      if (Date.now() >= expires) {
        return await update();
      }

      const home = await host.page("/");

      if (
        home.status !== 200 ||
        home.type !== "text/html" ||
        !home.body?.length
      ) {
        throw Error("Homepage unavailable");
      }
    }
  } catch {
    return await update(true);
  } finally {
    /* ======================================
       CLEAN UP HOSTING RESOURCES
       ====================================== */

    if (
      previews.get(receipt)?.lease === lease
    ) {
      previews.delete(receipt);
    }

    host?.close();
  }
}
