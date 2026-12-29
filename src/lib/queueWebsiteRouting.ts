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
   WEBSITE ROUTING AND RUNTIME PREPARATION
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

      reviewId:
        id,

      kind:
        s.domain,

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
       CREATE ROUTING TARGET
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
       VERIFY EXISTING ROUTING REQUEST

       Preserve valid requests created by
       earlier website release processing.
       ====================================== */

    if (prior.exists) {
      if (
        d.status !== "routing_queued" ||

        d.routePath !== route.path ||

        !isDeepStrictEqual(
          prior.get("target"),
          target
        )
      ) {
        return "blocked" as const;
      }

      if (
        prior.get("state") !==
          "awaiting_runtime" ||

        prior.get("public") !== false
      ) {
        return "waiting" as const;
      }
    } else if (
      d.status !== "awaiting_routing"
    ) {
      return "blocked" as const;
    }

    /* ======================================
       VALIDATE CUSTOMER PRODUCT IDENTITY
       ====================================== */

    const product = hash(
      "website-demo-v1:" + job
    );

    const pack =
      s.directory?.pack;

    const version =
      d.expectedKeyVersion;

    if (
      s.sourcePath !==
        "coreWebsiteProductionSources/" + id ||

      id !== hash(
        JSON.stringify([
          "live",
          owner,
          project,
          job,
          s.receipt
        ])
      ) ||

      !/^[a-f0-9]{64}$/.test(
        s.image
      ) ||

      !/^[a-f0-9]{64}$/.test(
        s.digest
      ) ||

      typeof pack !== "string" ||

      !/^package-v1-[a-f0-9]{64}$/.test(
        pack
      ) ||

      s.directory.product !== product ||

      s.directory.release !== hash(pack) ||

      s.directory.variable !==
        "STOCKAI_DIRECTORY_SECRET" ||

      !Number.isSafeInteger(version) ||

      version < 0
    ) {
      return "blocked" as const;
    }

    /* ======================================
       LOAD PERMANENT RUNTIME RECORDS
       ====================================== */

    const runtime = db.doc(
      "coreWebsiteRuntimes/" + id
    );

    const [
      record,
      source,
      link,
      build
    ] = await tx.getAll(
      runtime,

      db.doc(
        s.sourcePath
      ),

      db.doc(
        "coreProductLinks/" + product
      ),

      db.doc(
        "coreBuildJobs/" + job
      )
    );

    const input =
      source.data();

    /* ======================================
       VERIFY CONVERTED PRODUCTION SOURCE
       ====================================== */

    if (
      !input ||

      input.status !==
        "converted_checks_passed" ||

      input.reason !== "passed" ||

      input.format !==
        "production-source-v1" ||

      input.deploymentAuthorised !== false ||

      input.checkedDigest !== s.digest ||

      input.product !== product ||

      input.directoryRelease !== hash(pack) ||

      [
        "reviewId",
        "owner",
        "project",
        "job",
        "mode",
        "receipt",
        "digest",
        "convertedCheck",
        "sourceDigest",
        "fingerprint",
        "databaseSchemaId"
      ].some(
        (key) =>
          input[key] !== s[key]
      ) ||

      build.get(
        "workflow.receipts.packageDemo"
      ) !== pack ||

      link.get("job") !== job ||

      link.get("mode") !== "live" ||

      link.get("source") !== input.base ||

      link.get("paused") !== false ||

      link.get("permission") !==
        "directory" ||

      link.get("protocol") !== 1 ||

      link.get("version") !== version
    ) {
      return "blocked" as const;
    }

    /* ======================================
       PREPARE CUSTOMER RUNTIME PLAN

       Each website receives its own runtime
       identity and isolation requirements.

       No private credentials are stored
       inside this runtime plan.
       ====================================== */

    const plan = {
      target,

      routePath:
        route.path,

      deploymentPath:
        deployment.path,

      containerName:
        "stockai-web-" + id,

      isolation: {
        network:
          "none",

        readOnly:
          true,

        privileged:
          false,

        user:
          "1000:1000"
      },

      directory: {
        product,

        pack,

        release:
          hash(pack),

        expectedKeyVersion:
          version
      }
    };

    /* ======================================
       PREVENT DUPLICATE RUNTIME CREATION
       ====================================== */

    if (record.exists) {
      return (
        prior.exists &&

        prior.get("runtimePath") ===
          runtime.path &&

        isDeepStrictEqual(
          record.get("plan"),
          plan
        )
      )
        ? "existing" as const
        : "blocked" as const;
    }

    /* ======================================
       PREVENT REPLACING A MISSING RUNTIME
       WITHOUT REVIEW
       ====================================== */

    if (
      prior.exists &&

      prior.get("runtimePath") != null
    ) {
      return "blocked" as const;
    }

    const now = Date.now();

    /* ======================================
       REGISTER OR UPDATE WEBSITE ROUTING
       ====================================== */

    if (prior.exists) {
      tx.update(
        route,
        {
          runtimePath:
            runtime.path
        }
      );
    } else {
      tx.create(
        route,
        {
          target,

          state:
            "awaiting_runtime",

          public:
            false,

          runtimePath:
            runtime.path,

          createdAt:
            now
        }
      );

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
    }

    /* ======================================
       REGISTER PERMANENT WEBSITE RUNTIME

       The hosting worker must complete its
       own checks before website publication.
       ====================================== */

    tx.create(
      runtime,
      {
        plan,

        state:
          "queued",

        public:
          false,

        attempts:
          0,

        createdAt:
          now
      }
    );

    return "queued" as const;
  });
}
