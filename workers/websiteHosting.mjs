import {
  randomUUID
} from "node:crypto";

import {
  execFileSync
} from "node:child_process";

import {
  isDeepStrictEqual
} from "node:util";

import {
  pathToFileURL
} from "node:url";

import {
  access,
  hash
} from "../src/lib/previewAccess.mjs";

import {
  verifySource
} from "../src/lib/releaseSource.mjs";

import {
  startDemo
} from "./demoHost.mjs";

import {
  loadService
} from "./startWebsite.mjs";

/* ==========================================
   STOCKAI-PRO
   PRODUCTION WEBSITE HOSTING VALIDATION
   ========================================== */

const waiting =
  "awaiting_hosting";

const running =
  "hosting_checking";

/* ==========================================
   VERIFY CUSTOMER HOSTING REQUEST
   ========================================== */

async function inspectRequest(
  db,
  tx,
  row,
  image,
  api
) {
  const spec = row.get("spec");

  const id = row.id;

  /* VERIFY PRODUCTION DEPLOYMENT IDENTITY */

  if (
    !spec ||

    spec.reviewId !== id ||

    spec.mode !== "live" ||

    spec.image !== image ||

    row.get(
      "deploymentAuthorised"
    ) !== false
  ) {
    return null;
  }

  const {
    owner,
    project,
    job,
    receipt,
    digest,
    directory
  } = spec;

  /* ========================================
     VERIFY CUSTOMER AND PRODUCT IDENTITY
     ======================================== */

  if (
    owner ===
      process.env.CORE_TEST_CUSTOMER_UID ||

    id !== hash(
      JSON.stringify([
        "live",
        owner,
        project,
        job,
        receipt
      ])
    ) ||

    project !==
      "project-" +
      hash(
        JSON.stringify([
          owner,
          job,
          "live"
        ])
      ) ||

    directory?.product !==
      hash(
        "website-demo-v1:" + job
      ) ||

    directory.variable !==
      "STOCKAI_DIRECTORY_SECRET" ||

    ![
      "existing",
      "subdomain"
    ].includes(spec.domain)
  ) {
    return null;
  }

  /* ========================================
     VERIFY PURCHASED WEBSITE ACCESS
     ======================================== */

  const current = await access(
    db,
    tx,
    job,
    owner
  );

  if (
    !current ||

    current.mode !== "live" ||

    current.project !== project ||

    current.receipt !== receipt
  ) {
    return null;
  }

  /* VERIFY CUSTOMER ACCOUNT STATUS */

  try {
    await api.checkAccount(
      db,
      tx,
      owner
    );
  } catch (e) {
    if (e instanceof api.AccessDenied) {
      return null;
    }

    throw e;
  }

  /* ========================================
     IDENTIFY VERIFIED PRODUCTION SOURCE
     ======================================== */

  const source = db.doc(
    "coreWebsiteProductionSources/" +
    id
  );

  const root = db.doc(
    "tenants/" +
    owner +
    "/projects/" +
    project +
    "/environments/live-production"
  );

  if (
    source.path !==
      spec.sourcePath ||

    root.path !==
      spec.databaseRoot ||

    typeof spec.convertedCheck !==
      "string" ||

    !/^[a-f0-9-]{36}$/.test(
      spec.convertedCheck
    )
  ) {
    return null;
  }

  /* ========================================
     RETRIEVE HOSTING AUTHORISATION RECORDS
     ======================================== */

  const [
    output,
    test,
    review,
    agreement,
    purchase,
    payment,
    link,
    build,
    env,
    plan,
    design
  ] = await tx.getAll(
    source,

    source
      .collection("convertedChecks")
      .doc(spec.convertedCheck),

    db.doc(
      "coreWebsiteReviews/" + id
    ),

    db.doc(
      "coreAgreements/" + job
    ),

    db.doc(
      "appBuilderPurchases/" +
      project
    ),

    db.doc(
      "coreWebsitePayments/" + job
    ),

    db.doc(
      "coreProductLinks/" +
      directory.product
    ),

    db.doc(
      "coreBuildJobs/" + job
    ),

    root,

    db.doc(
      "coreWebsiteConversionPlans/" +
      id
    ),

    db.doc(
      "coreBuildJobs/" +
      job +
      "/artifacts/architecture-v1"
    )
  );

  const d = output.data();

  const p = payment.data();

  /* ========================================
     VERIFY SUCCESSFUL PRODUCTION TESTING
     ======================================== */

  if (
    !d ||

    d.status !==
      "converted_checks_passed" ||

    d.reason !== "passed" ||

    d.format !==
      "production-source-v1" ||

    d.deploymentAuthorised !== false ||

    d.checkedDigest !== digest ||

    d.convertedCheck !==
      spec.convertedCheck ||

    !Number.isInteger(d.count) ||

    d.count < 1 ||

    d.count > 20 ||

    [
      "reviewId",
      "mode",
      "owner",
      "project",
      "job",
      "receipt",
      "digest",
      "sourceDigest",
      "fingerprint",
      "databaseSchemaId"
    ].some(
      (k) => d[k] !== spec[k]
    ) ||

    test.get("reason") !==
      "passed" ||

    test.get("digest") !==
      digest ||

    test.get("image") !==
      image ||

    test.get("receipt") !==
      receipt ||

    test.get("sourceDigest") !==
      spec.sourceDigest ||

    test.get("checkedAt") !==
      d.updated ||

    review.get("state") !==
      "approved" ||

    [
      "mode",
      "owner",
      "job",
      "project",
      "receipt"
    ].some(
      (k) => review.get(k) !== spec[k]
    ) ||

    agreement.get(
      "approval.reviewId"
    ) !== id ||

    agreement.get(
      "approval.receipt"
    ) !== receipt ||

    agreement.get(
      "terms.domain"
    ) !== spec.domain ||

    purchase.get("reviewId") !==
      id ||

    purchase.get("status") !==
      "paid" ||

    purchase.get(
      "approvedReceipt"
    ) !== receipt ||

    !p ||

    p.uid !== owner ||

    p.id !== job ||

    p.project !== project ||

    p.mode !== "live" ||

    p.state !== "verified" ||

    !p.verifiedAt ||

    !Number.isSafeInteger(p.amount) ||

    p.amount <= 0 ||

    p.amount !==
      agreement.get("terms.price") ||

    p.amount !==
      purchase.get("amount") ||

    p.digest !==
      agreement.get("digest") ||

    p.digest !==
      purchase.get("digest") ||

    !p.reference ||

    p.reference !==
      agreement.get("paymentReference") ||

    p.reference !==
      purchase.get("paymentReference")
  ) {
    return null;
  }

  /* ========================================
     VERIFY CUSTOMER DIRECTORY CONNECTION
     ======================================== */

  const version =
    row.get("expectedKeyVersion");

  const pages = link.get("pages");

  if (
    !Number.isSafeInteger(version) ||

    version < 0 ||

    link.get("version") !== version ||

    link.get("permission") !==
      "directory" ||

    link.get("protocol") !== 1 ||

    link.get("source") !== d.base ||

    d.product !== directory.product ||

    build.get(
      "workflow.receipts.packageDemo"
    ) !== directory.pack ||

    d.directoryRelease !==
      directory.release ||

    directory.release !==
      hash(directory.pack) ||

    plan.get("status") !==
      "planned" ||

    plan.get(
      "deploymentAuthorised"
    ) !== false ||

    plan.get("fingerprint") !==
      spec.fingerprint ||

    plan.get("domain") !==
      spec.domain ||

    env.get("status") !==
      "registered" ||

    env.get("schemaId") !==
      spec.databaseSchemaId ||

    env.get("owner") !== owner ||

    env.get("project") !== project ||

    !Array.isArray(pages) ||

    !pages.length ||

    pages.length > 100
  ) {
    return null;
  }

  /* ========================================
     VERIFY APPROVED WEBSITE ARCHITECTURE

     The hosting process must validate every
     approved customer page.
     ======================================== */

  const screens = design.get(
    "design.screens"
  );

  if (
    !Array.isArray(screens) ||

    screens.length !== pages.length ||

    design.get("digest") !==
      plan.get("architecture") ||

    build.get(
      "workflow.receipts.design"
    ) !==
      "architecture-v1-" +
      design.get("digest") ||

    screens.some(
      (s, i) =>
        typeof s?.title !== "string" ||

        s.title.trim() !==
          pages[i]?.title ||

        s.path !== pages[i]?.path
    )
  ) {
    return null;
  }

  /* ========================================
     VERIFY CUSTOMER WEBSITE PAGE ROUTES
     ======================================== */

  const paths = pages.map(
    (page) => page?.path
  );

  if (
    !paths.includes("/") ||

    new Set(paths).size !==
      paths.length ||

    paths.some(
      (path) =>
        typeof path !== "string" ||

        path.length > 240 ||

        !/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(
          path
        ) ||

        /^\/api(?:\/|$)/.test(path)
    )
  ) {
    return null;
  }

  /* RETURN VERIFIED HOSTING REQUIREMENTS */

  return {
    source,
    d,
    paths,
    version,
    spec
  };
}

/* ==========================================
   PROCESS ONE WEBSITE HOSTING REQUEST
   ========================================== */

export async function hostOne(
  db,
  image,
  signal,
  api,
  launch = startDemo
) {
  signal.throwIfAborted();

  const queue = db.collection(
    "coreWebsiteDeployments"
  );

  const token = randomUUID();

  /* ========================================
     CLAIM AVAILABLE HOSTING REQUEST
     ======================================== */

  const claim =
    await db.runTransaction(
      async (tx) => {
        const now = Date.now();

        const [
          platform,
          flags
        ] = await tx.getAll(
          db.doc(
            "settings/platform"
          ),

          db.doc(
            "settings/coreEngines"
          )
        );

        /* VERIFY PLATFORM OPERATING STATUS */

        if (
          !platform.exists ||

          platform.get("maintenance") ||

          platform.get("demosPaused") ||

          flags.get("core") !== true ||

          flags.get("website") !== true
        ) {
          return {
            state: "disabled"
          };
        }

        /* ====================================
           RECOVER INTERRUPTED HOSTING REQUESTS
           ==================================== */

        const expired = await tx.get(
          queue

            .where(
              "status",
              "==",
              running
            )

            .where(
              "leaseUntil",
              "<=",
              now
            )

            .orderBy(
              "leaseUntil"
            )

            .limit(1)
        );

        /* ====================================
           RETRIEVE NEXT AVAILABLE WEBSITE
           ==================================== */

        const batch = expired.empty
          ? await tx.get(
              queue

                .where(
                  "status",
                  "==",
                  waiting
                )

                .limit(1)
            )
          : expired;

        const row = batch.docs[0];

        if (!row) {
          return {
            state: "idle"
          };
        }

        /* ====================================
           VERIFY HOSTING AUTHORITY
           ==================================== */

        const auth =
          await inspectRequest(
            db,
            tx,
            row,
            image,
            api
          );

        const attempts =
          row.get("attempts");

        /* ====================================
           CONTROL HOSTING RETRY LIMIT
           ==================================== */

        if (
          !auth ||

          !Number.isInteger(attempts) ||

          attempts < 0 ||

          attempts >= 3
        ) {
          tx.update(
            row.ref,

            {
              status: "held",

              reason:
                "authority_or_attempt_limit",

              token: null,

              leaseUntil: null,

              updated: now
            }
          );

          return {
            state: "held"
          };
        }

        /* ====================================
           RESERVE HOSTING EXECUTION
           ==================================== */

        const leaseUntil =
          now + 480000;

        tx.update(
          row.ref,

          {
            status: running,

            attempts:
              attempts + 1,

            token,

            leaseUntil,

            startedAt: now,

            updated: now
          }
        );

        return {
          state: running,

          ref: row.ref,

          auth,

          leaseUntil
        };
      }
    );

  if (claim.state !== running) {
    return claim;
  }

  const {
    auth,
    ref,
    leaseUntil
  } = claim;

  const {
    d,
    source,
    paths
  } = auth;

  let reason = "host_error";

  let checked = 0;

  let chunks;

  let host;

  try {
    /* ======================================
       RETRIEVE PRODUCTION WEBSITE SOURCE
       ====================================== */

    chunks = await db.getAll(
      ...Array.from(
        {
          length: d.count
        },

        (_, i) =>
          source
            .collection("chunks")
            .doc(String(i))
      )
    );

    reason = "source_review";

    const parts = chunks.map(
      (c) => c.get("data")
    );

    /* ======================================
       VERIFY COMPLETE PRODUCTION PACKAGE
       ====================================== */

    const entries = verifySource(
      d,
      parts,
      true
    );

    const bytes =
      Buffer.concat(parts);

    const files = new Map();

    let offset = 0;

    /* ======================================
       RECONSTRUCT INDIVIDUAL WEBSITE FILES
       ====================================== */

    for (
      const {
        path,
        size
      } of entries
    ) {
      files.set(
        path,

        bytes.toString(
          "utf8",
          offset,
          offset + size
        )
      );

      offset += size;
    }

    reason = "host_error";

    /* ======================================
       ESTABLISH HOSTING TIME LIMIT
       ====================================== */

    const stop = AbortSignal.any([
      signal,

      AbortSignal.timeout(
        Math.max(
          1,

          leaseUntil -
          Date.now() -
          15000
        )
      )
    ]);

    /* ======================================
       LAUNCH ISOLATED PRODUCTION WEBSITE

       Reuse the existing isolated container
       infrastructure for private validation.

       No public network access is enabled.
       ====================================== */

    host = await launch(
      image,

      {
        base: d.base,

        digest: d.digest,

        files
      },

      stop
    );

    /* ======================================
       VERIFY EACH APPROVED WEBSITE PAGE
       ====================================== */

    for (const path of paths) {
      stop.throwIfAborted();

      const page = await host.page(
        path
      );

      if (
        page.status !== 200 ||

        page.type !== "text/html" ||

        !Buffer.isBuffer(page.body) ||

        !page.body.length
      ) {
        reason = "page_failed";

        break;
      }

      checked++;
    }

    stop.throwIfAborted();

    /* CONFIRM ALL CUSTOMER PAGES PASSED */

    if (
      !host.closed &&

      checked === paths.length
    ) {
      reason = "passed";
    }
  } catch {
    signal.throwIfAborted();
  } finally {
    /* ======================================
       RELEASE TEMPORARY VALIDATION HOST

       Permanent customer hosting is provisioned
       separately after domain verification.
       ====================================== */

    host?.close();
  }

  /* ========================================
     FINAL HOSTING VALIDATION TRANSACTION
     ======================================== */

  return db.runTransaction(
    async (tx) => {
      const row = await tx.get(ref);

      /* ====================================
         PREVENT STALE HOSTING APPROVAL
         ==================================== */

      if (
        row.get("status") !== running ||

        row.get("token") !== token ||

        row.get("leaseUntil") !==
          leaseUntil ||

        Date.now() >= leaseUntil
      ) {
        return {
          state: "lost"
        };
      }

      let outcome = reason;

      /* ====================================
         RECHECK CUSTOMER AND PAYMENT AUTHORITY
         ==================================== */

      const current =
        await inspectRequest(
          db,
          tx,
          row,
          image,
          api
        );

      if (
        !current ||

        current.version !== auth.version ||

        !isDeepStrictEqual(
          current.spec,
          auth.spec
        ) ||

        !isDeepStrictEqual(
          current.d,
          d
        ) ||

        !isDeepStrictEqual(
          current.paths,
          paths
        )
      ) {
        outcome = "authority_changed";
      }

      /* ====================================
         CONFIRM SOURCE REMAINED UNCHANGED
         DURING HOSTING EXECUTION
         ==================================== */

      if (outcome === "passed") {
        const fresh = await tx.getAll(
          ...chunks.map(
            (c) => c.ref
          )
        );

        if (
          fresh.some(
            (c, i) =>
              !c.updateTime?.isEqual(
                chunks[i].updateTime
              )
          )
        ) {
          outcome = "source_changed";
        }
      }

      signal.throwIfAborted();

      const now = Date.now();

      if (now >= leaseUntil) {
        return {
          state: "lost"
        };
      }

      /* ====================================
         DETERMINE NEXT HOSTING STAGE
         ==================================== */

      const status =
        outcome === "passed"

          ? "awaiting_domain"

          : outcome === "host_error" &&
            row.get("attempts") < 3

            ? waiting

            : "held";

      /* ====================================
         PRESERVE HOSTING VALIDATION HISTORY
         ==================================== */

      tx.create(
        ref
          .collection("hostingChecks")
          .doc(token),

        {
          reason:
            outcome,

          checkedAt:
            now,

          digest:
            d.digest,

          image,

          pagesChecked:
            checked,

          pagesExpected:
            paths.length,

          keyVersion:
            auth.version
        }
      );

      /* ====================================
         UPDATE WEBSITE DEPLOYMENT PROGRESS
         ==================================== */

      tx.update(
        ref,

        {
          status,

          reason:
            outcome,

          hostingCheck:
            token,

          updated:
            now,

          pagesChecked:
            checked,

          pagesExpected:
            paths.length,

          token:
            null,

          leaseUntil:
            null,

          deploymentAuthorised:
            false
        }
      );

      return {
        state: status
      };
    }
  );
}

/* ==========================================
   START PRODUCTION HOSTING VALIDATION WORKER
   ========================================== */

async function start(
  image,
  signal
) {
  /* VERIFY ISOLATED LINUX ENVIRONMENT */

  if (
    process.platform !== "linux" ||

    !process.getuid?.() ||

    !/^[a-f0-9]{64}$/.test(
      image ?? ""
    )
  ) {
    throw Error(
      "Invalid host"
    );
  }

  const inspect = (...args) =>
    execFileSync(
      "/usr/bin/podman",

      args,

      {
        encoding: "utf8",

        timeout: 15000,

        env: {
          PATH:
            "/usr/bin:/bin",

          HOME:
            process.env.HOME,

          XDG_RUNTIME_DIR:
            process.env.XDG_RUNTIME_DIR
        }
      }
    ).trim();

  /* ========================================
     VERIFY ROOTLESS CONTAINER OPERATION
     AND AUTHORISED HOSTING IMAGE
     ======================================== */

  if (
    inspect(
      "info",

      "--format",

      "{{.Host.Security.Rootless}}"
    ) !== "true" ||

    inspect(
      "image",

      "inspect",

      "--format",

      "{{.Id}}",

      image
    ).replace(
      /^sha256:/,
      ""
    ) !== image
  ) {
    throw Error(
      "Unverified host"
    );
  }

  /* ========================================
     LOAD EXISTING STOCKAI ENGINE SERVICES
     ======================================== */

  const {
    poll,
    preflight
  } = await loadService();

  const {
    database
  } = await import(
    "../src/lib/store.ts"
  );

  const api = await import(
    "../src/lib/productionAccess.ts"
  );

  /* VERIFY EXECUTION INFRASTRUCTURE */

  await preflight(
    image,
    signal
  );

  const db = database();

  try {
    await poll(
      signal,

      () =>
        hostOne(
          db,
          image,
          signal,
          api
        )
    );
  } finally {
    await db.terminate();
  }
}

/* ==========================================
   WORKER STARTUP AND GRACEFUL SHUTDOWN
   ========================================== */

if (
  process.argv[1] &&

  pathToFileURL(
    process.argv[1]
  ).href === import.meta.url
) {
  const controller =
    new AbortController();

  const stop = () =>
    controller.abort();

  process.once(
    "SIGINT",
    stop
  );

  process.once(
    "SIGTERM",
    stop
  );

  try {
    await start(
      process.argv[2],

      controller.signal
    );
  } catch {
    if (!controller.signal.aborted) {
      console.error(
        "Website hosting checks could not start"
      );

      process.exitCode = 1;
    }
  }
}
