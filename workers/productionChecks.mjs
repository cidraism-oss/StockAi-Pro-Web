import {
  randomUUID
} from "node:crypto";

import {
  execFileSync
} from "node:child_process";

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
  productionFiles
} from "./productionSource.mjs";

/* ==========================================
   STOCKAI CORE
   PRODUCTION QUALITY CONTROL WORKER
   ========================================== */

const waiting =
  "awaiting_production_checks";

const running =
  "production_checking";

const passed =
  "production_checks_passed";

const fields = [
  "reviewId",

  "owner",

  "project",

  "job",

  "mode",

  "receipt",

  "base",

  "digest",

  "approvedAt",

  "createdAt"
];

/* ==========================================
   VERIFY PRODUCTION RELEASE AUTHORITY
   ========================================== */

async function authorised(
  db,
  tx,
  id,
  d
) {
  /* VERIFY RELEASE IDENTITY */

  if (
    d.mode !== "live" ||

    d.reviewId !== id ||

    id !== hash(
      JSON.stringify([
        "live",

        d.owner,

        d.project,

        d.job,

        d.receipt
      ])
    )
  ) {
    return null;
  }

  /* VERIFY CURRENT CUSTOMER ACCESS */

  const p = await access(
    db,

    tx,

    d.job,

    d.owner
  );

  if (
    !p ||

    p.mode !== "live" ||

    p.project !== d.project ||

    p.receipt !== d.receipt
  ) {
    return null;
  }

  /* ========================================
     RETRIEVE RELEASE AUTHORITIES
     ======================================== */

  const [
    review,

    release,

    link,

    agreement
  ] = await tx.getAll(
    db.doc(
      "coreWebsiteReviews/" + id
    ),

    db.doc(
      "coreWebsiteReleases/" + id
    ),

    db.doc(
      "coreProductLinks/" +
      hash(
        "website-demo-v1:" + d.job
      )
    ),

    db.doc(
      "coreAgreements/" + d.job
    )
  );

  const s = release.data();

  /* ========================================
     FINAL CUSTOMER AND PAYMENT VALIDATION
     ======================================== */

  if (
    !s ||

    fields.some(
      field =>
        s[field] !== d[field]
    ) ||

    review.get("state") !==
      "approved" ||

    review.get("createdAt") !==
      d.approvedAt ||

    [
      "owner",
      "project",
      "job",
      "mode",
      "receipt"
    ].some(
      field =>
        review.get(field) !==
          d[field]
    ) ||

    agreement.get(
      "paymentStatus"
    ) !== "verified" ||

    link.get("source") !==
      d.base ||

    link.get("permission") !==
      "directory" ||

    !Array.isArray(
      link.get("pages")
    ) ||

    !Number.isInteger(
      s.count
    ) ||

    s.count < 1 ||

    s.count > 20
  ) {
    return null;
  }

  return {
    source: s,

    pages:
      link.get("pages"),

    ref:
      release.ref,

    version:
      release.updateTime
  };
}

/* ==========================================
   PROCESS ONE PRODUCTION QUALITY JOB
   ========================================== */

export async function checkOne(
  db,
  image,
  signal,
  api
) {
  signal.throwIfAborted();

  const queue = db.collection(
    "coreWebsitePublishQueue"
  );

  const token = randomUUID();

  /* ========================================
     CLAIM PRODUCTION CHECK
     ======================================== */

  const claim =
    await db.runTransaction(
      async tx => {
        const now = Date.now();

        const [
          flags,

          platform
        ] = await tx.getAll(
          db.doc(
            "settings/coreEngines"
          ),

          db.doc(
            "settings/platform"
          )
        );

        /* CHECK PLATFORM OPERATING STATUS */

        if (
          !flags.get("core") ||

          !flags.get("website") ||

          platform.get("maintenance") ||

          platform.get("demosPaused")
        ) {
          return {
            state: "disabled"
          };
        }

        /* ==================================
           RECOVER INTERRUPTED QUALITY CHECKS
           ================================== */

        const old = await tx.get(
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

            .orderBy("leaseUntil")

            .limit(1)
        );

        /* RETRIEVE NEXT AVAILABLE WEBSITE */

        const batch = old.empty
          ? await tx.get(
              queue

                .where(
                  "status",

                  "==",

                  waiting
                )

                .limit(1)
            )
          : old;

        const row = batch.docs[0];

        if (!row) {
          return {
            state: "idle"
          };
        }

        const d = row.data();

        /* VERIFY PRODUCTION ELIGIBILITY */

        const auth = await authorised(
          db,

          tx,

          row.id,

          d
        );

        /* PREVENT UNLIMITED RETRIES */

        if (
          !auth ||

          !Number.isInteger(
            d.attempts
          ) ||

          d.attempts < 0 ||

          d.attempts >= 3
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

        /* ==================================
           RESERVE QUALITY CHECK WORKER
           ================================== */

        const leaseUntil =
          now + 480000;

        tx.update(
          row.ref,

          {
            status: running,

            attempts:
              d.attempts + 1,

            token,

            leaseUntil,

            updated: now
          }
        );

        return {
          state: running,

          ...auth,

          d,

          task: row.ref,

          leaseUntil
        };
      }
    );

  if (
    claim.state !== running
  ) {
    return claim;
  }

  /* ========================================
     RECONSTRUCT AND TEST WEBSITE
     ======================================== */

  let outcome =
    "runner_error";

  let parts;

  try {
    /* RETRIEVE APPROVED RELEASE CHUNKS */

    parts = await db.getAll(
      ...Array.from(
        {
          length:
            claim.source.count
        },

        (_, i) =>
          claim.ref

            .collection("chunks")

            .doc(String(i))
      )
    );

    outcome =
      "source_review";

    /* VERIFY WEBSITE SOURCE */

    const files = productionFiles(
      claim.source,

      parts.map(
        part =>
          part.get("data")
      ),

      claim.pages,

      api
    );

    outcome =
      "runner_error";

    /* ======================================
       ESTABLISH TESTING TIME LIMIT
       ====================================== */

    const timeout = Math.max(
      1,

      claim.leaseUntil -
        Date.now() -
        15000
    );

    const stop = AbortSignal.any([
      signal,

      AbortSignal.timeout(timeout)
    ]);

    /* ======================================
       ISOLATED TYPESCRIPT, BUILD AND TESTS
       ====================================== */

    const result =
      await api.isolatedCheck(
        image,

        claim.d.base
      )({
        files,

        digest:
          claim.d.digest,

        signal:
          stop
      });

    stop.throwIfAborted();

    /* VERIFY TEST RESULT IDENTITY */

    outcome =
      result.digest ===
        claim.d.digest &&

      result.passed === true &&

      Array.isArray(
        result.errors
      ) &&

      result.errors.length === 0

        ? "passed"

        : "checks_failed";

  } catch {
    signal.throwIfAborted();
  }

  /* ========================================
     FINAL TRANSACTIONAL QUALITY DECISION
     ======================================== */

  return db.runTransaction(
    async tx => {
      const row =
        await tx.get(claim.task);

      const d = row.data();

      /* PREVENT STALE WORKER APPROVAL */

      if (
        !d ||

        d.status !== running ||

        d.token !== token ||

        d.leaseUntil !==
          claim.leaseUntil ||

        d.leaseUntil <= Date.now()
      ) {
        return {
          state: "lost"
        };
      }

      let reason = outcome;

      /* RECHECK CUSTOMER, PAYMENT AND SOURCE */

      const current =
        await authorised(
          db,

          tx,

          row.id,

          d
        );

      if (
        !current ||

        fields.some(
          field =>
            d[field] !== claim.d[field]
        ) ||

        !current.version.isEqual(
          claim.version
        ) ||

        JSON.stringify(
          current.pages
        ) !== JSON.stringify(
          claim.pages
        )
      ) {
        reason =
          "authority_changed";
      }

      /* ====================================
         CONFIRM SOURCE REMAINED UNCHANGED
         ==================================== */

      if (reason === "passed") {
        const latest =
          await tx.getAll(
            ...parts.map(
              part => part.ref
            )
          );

        if (
          latest.some(
            (part, i) =>
              !part.updateTime?.isEqual(
                parts[i].updateTime
              )
          )
        ) {
          reason =
            "source_changed";
        }
      }

      signal.throwIfAborted();

      const now = Date.now();

      if (
        now >= claim.leaseUntil
      ) {
        return {
          state: "lost"
        };
      }

      /* ====================================
         DETERMINE NEXT WORKFLOW STAGE
         ==================================== */

      const status =
        reason === "passed"

          ? passed

          : reason === "runner_error" &&

            d.attempts < 3

            ? waiting

            : "held";

      /* RECORD PERMANENT QUALITY HISTORY */

      tx.create(
        claim.task

          .collection(
            "productionChecks"
          )

          .doc(token),

        {
          image,

          reason,

          digest:
            claim.d.digest,

          receipt:
            claim.d.receipt,

          checkedAt:
            now
        }
      );

      /* UPDATE PRODUCTION WORKFLOW */

      tx.update(
        claim.task,

        {
          status,

          reason,

          updated: now,

          token: null,

          leaseUntil: null,

          productionCheck: token,

          checkedDigest:
            status === passed
              ? d.digest
              : null
        }
      );

      return {
        state: status
      };
    }
  );
}

/* ==========================================
   START DEDICATED QUALITY CONTROL SERVICE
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
      "Invalid runner"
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

  /* VERIFY ROOTLESS CONTAINER OPERATION */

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
      "Unverified runner"
    );
  }

  /* ========================================
     LOAD EXISTING STOCKAI CORE SERVICES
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

  const api = {
    ...await import(
      "../src/lib/demoAssistant.ts"
    ),

    ...await import(
      "../src/lib/voiceWorker.ts"
    ),

    ...await import(
      "../src/lib/voiceWidget.ts"
    ),

    ...await import(
      "../src/lib/sourceInspection.ts"
    ),

    ...await import(
      "./isolatedChecks.ts"
    )
  };

  /* VERIFY TEST RUNNER BEFORE ACCEPTING JOBS */

  await preflight(
    image,

    signal
  );

  const db = database();

  try {
    await poll(
      signal,

      () =>
        checkOne(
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
   SERVICE STARTUP AND GRACEFUL SHUTDOWN
   ========================================== */

if (
  process.argv[1] &&

  pathToFileURL(
    process.argv[1]
  ).href === import.meta.url
) {
  const stop =
    new AbortController();

  const drain = () =>
    stop.abort();

  process.once(
    "SIGINT",

    drain
  );

  process.once(
    "SIGTERM",

    drain
  );

  try {
    await start(
      process.argv[2],

      stop.signal
    );

  } catch {
    if (!stop.signal.aborted) {
      console.error(
        "Production checker could not start"
      );

      process.exitCode = 1;
    }
  }
}
