import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  isDeepStrictEqual
} from "node:util";

import {
  hash
} from "./previewAccess.mjs";

import {
  hostname
} from "./websiteDomain";

import {
  checkAccount
} from "./productionAccess";

/* ==========================================
   STOCKAI-PRO
   WEBSITE ROUTING PREPARATION
   ========================================== */

export async function queueWebsiteRouting(
  db: Firestore,
  id: string,
  job: string,
  owner: string
) {
  /* ========================================
     VALIDATE REQUEST IDENTIFIERS
     ======================================== */

  if (
    !/^[a-f0-9]{64}$/.test(id) ||
    !/^brief-[a-f0-9]{64}$/.test(job) ||
    !owner ||
    owner === process.env.CORE_TEST_CUSTOMER_UID
  ) {
    return "blocked" as const;
  }

  return db.runTransaction(async (tx) => {
    await checkAccount(
      db,
      tx,
      owner
    );

    const deployment = db.doc(
      "coreWebsiteDeployments/" + id
    );

    /* ======================================
       LOAD WEBSITE RELEASE RECORDS
       ====================================== */

    const [
      task,
      domain,
      review,
      agreement,
      payment,
      platform,
      flags
    ] = await tx.getAll(
      deployment,

      db.doc(
        "coreWebsiteDomains/" + id
      ),

      db.doc(
        "coreWebsiteReviews/" + id
      ),

      db.doc(
        "coreAgreements/" + job
      ),

      db.doc(
        "coreWebsitePayments/" + job
      ),

      db.doc(
        "settings/platform"
      ),

      db.doc(
        "settings/coreEngines"
      )
    );

    const d = task.data();
    const s = d?.spec;

    const a = agreement.data();
    const p = payment.data();

    const project =
      "project-" +
      hash(
        JSON.stringify([
          owner,
          job,
          "live"
        ])
      );

    /* ======================================
       VALIDATE PLATFORM AND CUSTOMER ACCESS
       ====================================== */

    if (
      !d ||
      !s ||
      !a ||
      !p ||

      !platform.exists ||

      platform.get("maintenance") === true ||

      flags.get("core") !== true ||

      flags.get("website") !== true ||

      review.get("state") !== "approved" ||

      review.get("mode") !== "live" ||

      review.get("job") !== job ||

      review.get("owner") !== owner ||

      a.owner !== owner ||

      a.approval?.reviewId !== id ||

      !s.receipt ||

      a.approval.receipt !== s.receipt ||

      a.receipt?.project !== project ||

      a.paymentStatus !== "verified" ||

      p.state !== "verified" ||

      p.uid !== owner ||

      p.id !== job ||

      p.project !== project ||

      p.mode !== "live" ||

      !p.reference ||

      p.reference !== a.paymentReference ||

      !p.digest ||

      p.digest !== a.digest ||

      !Number.isSafeInteger(p.amount) ||

      p.amount <= 0 ||

      p.amount !== a.terms?.price ||

      p.amount !== a.receipt.price ||

      a.terms.domain !== s.domain ||

      s.owner !== owner ||

      s.job !== job ||

      s.project !== project ||

      s.reviewId !== id ||

      s.mode !== "live" ||

      !s.digest ||

      !s.image ||

      !s.sourcePath ||

      d.deploymentAuthorised !== false ||

      d.reason !== "passed"
    ) {
      return "blocked" as const;
    }

    /* ======================================
       VALIDATE DEPLOYMENT STAGE
       ====================================== */

    if (
      ![
        "awaiting_routing",
        "routing_queued"
      ].includes(d.status)
    ) {
      return "waiting" as const;
    }

    const host = d.hostname;

    const method =
      s.domain === "existing"
        ? "dns_txt"
        : "platform_reservation";

    /* ======================================
       VALIDATE VERIFIED WEBSITE ADDRESS
       ====================================== */

    if (
      typeof host !== "string" ||

      ![
        "existing",
        "subdomain"
      ].includes(s.domain) ||

      host !== (
        s.domain === "existing"
          ? hostname(host)
          : "site-" +
            hash(project).slice(0, 20) +
            ".sites.stockai-pro.co.za"
      ) ||

      !Number.isSafeInteger(
        d.domainVerifiedAt
      ) ||

      d.domainMethod !== method ||

      !/^[a-f0-9-]{36}$/.test(
        d.hostingCheck
      )
    ) {
      return "blocked" as const;
    }

    const route = db.doc(
      "coreWebsiteRoutes/" + host
    );

    /* ======================================
       LOAD OWNERSHIP AND ROUTING RECORDS
       ====================================== */

    const [
      claim,
      check,
      prior
    ] = await tx.getAll(
      db.doc(
        "coreWebsiteHostnames/" + host
      ),

      deployment
        .collection("hostingChecks")
        .doc(d.hostingCheck),

      route
    );

    const identity = {
      host,
      owner,
      project,
      job,

      reviewId: id,

      kind: s.domain,

      method,

      verifiedAt:
        d.domainVerifiedAt
    };

    /* ======================================
       VERIFY DOMAIN OWNERSHIP
       ====================================== */

    for (
      const row of [
        domain,
        claim
      ]
    ) {
      if (
        row.get("state") !== "verified" ||

        Object.entries(identity).some(
          ([key, value]) =>
            row.get(key) !== value
        )
      ) {
        return "blocked" as const;
      }
    }

    /* ======================================
       VERIFY HOSTING QUALITY RESULTS
       ====================================== */

    if (
      check.get("reason") !== "passed" ||

      check.get("digest") !== s.digest ||

      check.get("image") !== s.image ||

      !Number.isInteger(
        d.pagesExpected
      ) ||

      d.pagesExpected < 1 ||

      d.pagesChecked !== d.pagesExpected ||

      check.get("pagesChecked") !==
        d.pagesExpected ||

      check.get("pagesExpected") !==
        d.pagesExpected
    ) {
      return "blocked" as const;
    }

    /* ======================================
       CREATE IMMUTABLE ROUTING TARGET
       ====================================== */

    const target = {
      ...identity,

      digest:
        s.digest,

      sourcePath:
        s.sourcePath,

      image:
        s.image,

      hostingCheck:
        d.hostingCheck
    };

    /* ======================================
       PREVENT DUPLICATE ROUTING REQUESTS
       ====================================== */

    if (prior.exists) {
      return (
        d.status === "routing_queued" &&

        d.routePath === route.path &&

        isDeepStrictEqual(
          prior.get("target"),
          target
        )
      )
        ? "existing" as const
        : "blocked" as const;
    }

    if (
      d.status !== "awaiting_routing"
    ) {
      return "blocked" as const;
    }

    const now = Date.now();

    /* ======================================
       REGISTER PERMANENT ROUTING REQUEST

       Public access remains disabled until
       the production runtime is operational
       and publication checks have passed.
       ====================================== */

    tx.create(
      route,
      {
        target,

        state:
          "awaiting_runtime",

        public:
          false,

        createdAt:
          now
      }
    );

    /* ======================================
       UPDATE WEBSITE DEPLOYMENT STATUS
       ====================================== */

    tx.update(
      deployment,
      {
        status:
          "routing_queued",

        routePath:
          route.path,

        routingQueuedAt:
          now
      }
    );

    return "queued" as const;
  });
}
