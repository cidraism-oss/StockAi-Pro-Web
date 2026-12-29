import {
  isDeepStrictEqual as equal
} from "node:util";

import {
  pathToFileURL
} from "node:url";

import {
  access,
  hash
} from "../src/lib/previewAccess.mjs";

import {
  loadService
} from "./startWebsite.mjs";

import {
  checkHttps
} from "./websiteHttps.mjs";

/* ==========================================
   STOCKAI-PRO
   WEBSITE PUBLICATION AUTHORISATION
   ========================================== */

const valid = (value) =>
  typeof value === "string" &&
  /^[a-f0-9]{64}$/.test(value);

const same = (
  a,
  b,
  keys
) =>
  keys.every(
    (key) =>
      a?.[key] != null &&
      a[key] === b?.[key]
  );

/* ==========================================
   COLLECT PUBLICATION AUTHORISATION EVIDENCE
   ========================================== */

async function evidence(
  db,
  tx,
  id,
  api
) {
  const [
    runtime,
    deployment,
    https,
    platform,
    engines
  ] = await tx.getAll(
    db.doc(
      "coreWebsiteRuntimes/" + id
    ),

    db.doc(
      "coreWebsiteDeployments/" + id
    ),

    db.doc(
      "coreWebsiteHttps/" + id
    ),

    db.doc(
      "settings/platform"
    ),

    db.doc(
      "settings/coreEngines"
    )
  );

  const r =
    runtime.data();

  const d =
    deployment.data();

  const h =
    https.data();

  const t =
    r?.plan?.target;

  const s =
    d?.spec;

  const now =
    Date.now();

  /* ========================================
     VALIDATE PLATFORM AND WEBSITE IDENTITY
     ======================================== */

  if (
    !platform.exists ||

    platform.get("maintenance") === true ||

    engines.get("core") !== true ||

    engines.get("website") !== true ||

    !t ||

    !s ||

    t.reviewId !== id ||

    !valid(t.digest) ||

    !valid(t.image) ||

    !t.owner ||

    t.owner ===
      process.env.CORE_TEST_CUSTOMER_UID ||

    !/^brief-[a-f0-9]{64}$/.test(
      t.job
    ) ||

    !/^[a-z0-9.-]{1,240}$/.test(
      t.host
    ) ||

    !/^[a-f0-9-]{36}$/.test(
      t.hostingCheck
    ) ||

    t.project !==
      "project-" +
      hash(
        JSON.stringify([
          t.owner,
          t.job,
          "live"
        ])
      ) ||

    s.mode !== "live" ||

    !s.receipt ||

    s.domain !== t.kind ||

    id !== hash(
      JSON.stringify([
        "live",
        t.owner,
        t.project,
        t.job,
        s.receipt
      ])
    ) ||

    !same(
      t,
      s,
      [
        "reviewId",
        "owner",
        "project",
        "job",
        "digest",
        "image",
        "sourcePath"
      ]
    ) ||

    t.sourcePath !==
      "coreWebsiteProductionSources/" + id ||

    d.status !== "routing_queued" ||

    d.reason !== "passed" ||

    d.deploymentAuthorised !== false ||

    d.hostname !== t.host ||

    d.hostingCheck !== t.hostingCheck ||

    d.routePath !==
      "coreWebsiteRoutes/" + t.host ||

    r.plan.routePath !== d.routePath ||

    r.plan.deploymentPath !==
      deployment.ref.path ||

    r.public !== false ||

    r.state !== "private_running" ||

    !r.token ||

    !Number.isSafeInteger(
      r.heartbeat
    ) ||

    r.heartbeat > now ||

    now - r.heartbeat > 60000 ||

    !Number.isSafeInteger(
      r.leaseUntil
    ) ||

    r.leaseUntil <= now
  ) {
    return null;
  }

  /* ========================================
     VERIFY CURRENT HTTPS CERTIFICATE STATUS
     ======================================== */

  if (
    h?.state !== "transport_ready" ||

    !equal(
      h.target,
      t
    ) ||

    h.session !== hash(r.token) ||

    !Number.isSafeInteger(
      h.started
    ) ||

    !Number.isSafeInteger(
      h.checkedAt
    ) ||

    h.started > h.checkedAt ||

    h.checkedAt > now ||

    now - h.started >= 300000 ||

    !Number.isSafeInteger(
      h.validUntil
    ) ||

    h.validUntil <= now ||

    h.validUntil > h.started + 300000 ||

    !Array.isArray(
      h.checks
    ) ||

    !h.checks.length ||

    h.checks.length > 16 ||

    h.checks.some(
      (check) =>
        !check?.ip ||

        !check.fingerprint ||

        !Number.isSafeInteger(
          check.expires
        ) ||

        check.expires < h.validUntil ||

        ![
          "TLSv1.2",
          "TLSv1.3"
        ].includes(
          check.protocol
        ) ||

        !Number.isInteger(
          check.status
        ) ||

        check.status < 200 ||

        check.status >= 500
    )
  ) {
    return null;
  }

  /* ========================================
     VERIFY CUSTOMER ACCOUNT AUTHORISATION
     ======================================== */

  await api.checkAccount(
    db,
    tx,
    t.owner
  );

  const rights = await access(
    db,
    tx,
    t.job,
    t.owner
  );

  if (
    rights?.mode !== "live" ||

    rights.project !== t.project ||

    rights.receipt !== s.receipt
  ) {
    return null;
  }

  /* ========================================
     IDENTIFY CUSTOMER PRODUCT
     ======================================== */

  const product = hash(
    "website-demo-v1:" + t.job
  );

  /* ========================================
     LOAD PURCHASE AND PUBLICATION RECORDS
     ======================================== */

  const [
    route,
    domain,
    claim,
    review,
    agreement,
    payment,
    purchase,
    source,
    test,
    link
  ] = await tx.getAll(
    db.doc(
      d.routePath
    ),

    db.doc(
      "coreWebsiteDomains/" + id
    ),

    db.doc(
      "coreWebsiteHostnames/" + t.host
    ),

    db.doc(
      "coreWebsiteReviews/" + id
    ),

    db.doc(
      "coreAgreements/" + t.job
    ),

    db.doc(
      "coreWebsitePayments/" + t.job
    ),

    db.doc(
      "appBuilderPurchases/" + t.project
    ),

    db.doc(
      t.sourcePath
    ),

    deployment.ref
      .collection("hostingChecks")
      .doc(t.hostingCheck),

    db.doc(
      "coreProductLinks/" + product
    )
  );

  const p =
    payment.data();

  const a =
    agreement.data();

  const input =
    source.data();

  const version =
    d.expectedKeyVersion;

  /* ========================================
     VERIFY ROUTING AND DOMAIN OWNERSHIP
     ======================================== */

  if (
    route.get("state") !==
      "awaiting_runtime" ||

    route.get("public") !== false ||

    route.get("runtimePath") !==
      runtime.ref.path ||

    !equal(
      route.get("target"),
      t
    ) ||

    [
      domain,
      claim
    ].some(
      (row) =>
        row.get("state") !==
          "verified" ||

        !same(
          t,
          row.data(),
          [
            "reviewId",
            "owner",
            "project",
            "job",
            "host",
            "kind",
            "method",
            "verifiedAt"
          ]
        )
    ) ||

    review.get("state") !==
      "approved" ||

    !same(
      s,
      review.data(),
      [
        "owner",
        "project",
        "job",
        "mode",
        "receipt"
      ]
    ) ||

    a?.owner !== t.owner ||

    a.approval?.reviewId !== id ||

    a.approval.receipt !== s.receipt ||

    a.paymentStatus !== "verified" ||

    a.terms?.domain !== t.kind ||

    p?.state !== "verified" ||

    p.mode !== "live" ||

    p.uid !== t.owner ||

    p.id !== t.job ||

    p.project !== t.project ||

    !p.verifiedAt ||

    !p.reference ||

    !p.digest ||

    !Number.isSafeInteger(
      p.amount
    ) ||

    p.amount <= 0 ||

    p.amount !== a.terms.price ||

    p.digest !== a.digest ||

    p.reference !==
      a.paymentReference ||

    purchase.get("status") !==
      "paid" ||

    purchase.get("reviewId") !==
      id ||

    purchase.get("approvedReceipt") !==
      s.receipt ||

    purchase.get("ownerUid") !==
      t.owner ||

    purchase.get("amount") !==
      p.amount ||

    purchase.get("digest") !==
      p.digest ||

    purchase.get("paymentReference") !==
      p.reference
  ) {
    return null;
  }

  /* ========================================
     VERIFY PRODUCTION SOURCE AND HOSTING
     ======================================== */

  if (
    input?.status !==
      "converted_checks_passed" ||

    input.reason !== "passed" ||

    input.deploymentAuthorised !== false ||

    input.checkedDigest !== t.digest ||

    input.format !==
      "production-source-v1" ||

    input.product !== product ||

    !same(
      s,
      input,
      [
        "owner",
        "project",
        "job",
        "mode",
        "reviewId",
        "receipt",
        "digest",
        "sourceDigest",
        "convertedCheck",
        "fingerprint",
        "databaseSchemaId"
      ]
    ) ||

    test.get("reason") !== "passed" ||

    test.get("image") !== t.image ||

    test.get("digest") !== t.digest ||

    !Number.isInteger(
      d.pagesExpected
    ) ||

    d.pagesExpected < 1 ||

    d.pagesChecked !== d.pagesExpected ||

    test.get("pagesChecked") !==
      d.pagesExpected ||

    test.get("pagesExpected") !==
      d.pagesExpected ||

    !Number.isSafeInteger(
      version
    ) ||

    version < 1 ||

    r.credential?.version !==
      version ||

    r.plan.directory?.expectedKeyVersion !==
      version ||

    r.plan.directory.product !==
      product ||

    s.directory?.product !==
      product ||

    link.get("version") !==
      version ||

    link.get("paused") !== false ||

    link.get("permission") !==
      "directory" ||

    !valid(
      link.get("keyHash")
    ) ||

    link.get("pack") !==
      s.directory.pack ||

    !same(
      s,
      link.data(),
      [
        "owner",
        "project",
        "job",
        "mode"
      ]
    )
  ) {
    return null;
  }

  /* ========================================
     RETURN TIME-LIMITED AUTHORISATION
     ======================================== */

  return {
    target:
      t,

    session:
      h.session,

    httpsStarted:
      h.started,

    receipt:
      s.receipt,

    keyVersion:
      version,

    paymentDigest:
      p.digest,

    validUntil:
      Math.min(
        r.leaseUntil,

        h.validUntil,

        r.heartbeat + 60000
      )
  };
}

/* ==========================================
   ISSUE OR VERIFY PUBLICATION PERMISSION
   ========================================== */

export async function publicationGate(
  db,
  id,
  api,
  issue = false
) {
  if (!valid(id)) {
    throw Error(
      "Invalid review"
    );
  }

  const ref = db.doc(
    "coreWebsitePublications/" + id
  );

  return db.runTransaction(
    async (tx) => {
      const prior =
        await tx.get(ref);

      const proof =
        await evidence(
          db,
          tx,
          id,
          api
        );

      const now =
        Date.now();

      /* ====================================
         REMOVE INVALID AUTHORISATION
         ==================================== */

      if (
        !proof ||

        proof.validUntil <= now
      ) {
        if (
          issue &&
          prior.exists
        ) {
          tx.delete(ref);
        }

        return null;
      }

      const {
        validUntil,
        ...binding
      } = proof;

      /* ====================================
         VERIFY EXISTING PERMISSION
         ==================================== */

      if (!issue) {
        if (
          prior.get("state") !==
            "probe_authorised" ||

          !equal(
            prior.get("binding"),
            binding
          ) ||

          !Number.isSafeInteger(
            prior.get("validUntil")
          ) ||

          prior.get("validUntil") <= now
        ) {
          return null;
        }

        return {
          ...binding,

          validUntil:
            Math.min(
              validUntil,

              prior.get("validUntil")
            )
        };
      }

      /* ====================================
         ISSUE NEW ROUTING VERIFICATION PERMIT

         Public website activation remains
         disabled until the external website
         availability check succeeds.
         ==================================== */

      tx.set(
        ref,

        {
          state:
            "probe_authorised",

          binding,

          issuedAt:
            now,

          validUntil
        }
      );

      return proof;
    }
  );
}

/* ==========================================
   DIRECT PUBLICATION WORKER STARTUP
   ========================================== */

if (
  process.argv[1] &&

  pathToFileURL(
    process.argv[1]
  ).href === import.meta.url
) {
  let db;

  try {
    const id =
      process.argv[2];

    /* ======================================
       LOAD STOCKAI ENGINE SERVICES
       ====================================== */

    await loadService();

    const api = await import(
      "../src/lib/productionAccess.ts"
    );

    const {
      database
    } = await import(
      "../src/lib/store.ts"
    );

    db = database();

    /* ======================================
       REFRESH HTTPS VERIFICATION
       ====================================== */

    const state =
      await checkHttps(
        db,
        id
      );

    /* ======================================
       AUTHORISE WEBSITE ROUTING VERIFICATION
       ====================================== */

    const allowed =
      state === "transport_ready" &&

      await publicationGate(
        db,
        id,
        api,
        true
      );

    console.info(
      allowed
        ? "Routing probe authorised"
        : "Publication pending"
    );

    if (!allowed) {
      process.exitCode = 2;
    }
  } catch {
    console.error(
      "Publication check unavailable"
    );

    process.exitCode = 1;
  } finally {
    await db?.terminate();
  }
}
