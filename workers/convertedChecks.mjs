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
  loadService
} from "./startWebsite.mjs";

/* ==========================================
   STOCKAI-PRO
   CONVERTED WEBSITE QUALITY CONTROL WORKER
   ========================================== */

const waiting =
  "awaiting_converted_checks";

const running =
  "converted_checking";

const validCount = (n) =>
  Number.isInteger(n) &&
  n >= 1 &&
  n <= 20;

/* ==========================================
   VERIFY CONVERTED WEBSITE AUTHORITY
   ========================================== */

async function authority(
  db,
  tx,
  row,
  image,
  api
) {
  const d = row.data();

  const id = row.id;

  /* VERIFY PRODUCTION SOURCE IDENTITY */

  if (
    !d ||

    d.mode !== "live" ||

    d.reviewId !== id ||

    d.format !==
      "production-source-v1" ||

    d.deploymentAuthorised !== false ||

    !validCount(d.count) ||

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

  /* ========================================
     VERIFY CURRENT PURCHASED WEBSITE ACCESS
     ======================================== */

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
     VERIFY CUSTOMER ACCOUNT STATUS
     ======================================== */

  try {
    await api.checkAccount(
      db,
      tx,
      d.owner
    );
  } catch (e) {
    if (e instanceof api.AccessDenied) {
      return null;
    }

    throw e;
  }

  /* ========================================
     IDENTIFY ORIGINAL WEBSITE BUILD
     ======================================== */

  const build = db.doc(
    "coreBuildJobs/" + d.job
  );

  /* CUSTOMER-ISOLATED PRODUCTION DATABASE */

  const root = db.doc(
    "tenants/" +
    d.owner +
    "/projects/" +
    d.project +
    "/environments/live-production"
  );

  /* ========================================
     RETRIEVE QUALITY CONTROL AUTHORITIES
     ======================================== */

  const [
    candidate,
    release,
    queue,
    review,
    plan,
    job,
    design,
    env,
    binding
  ] = await tx.getAll(
    db.doc(
      "coreWebsiteConversionCandidates/" +
      id
    ),

    db.doc(
      "coreWebsiteReleases/" + id
    ),

    db.doc(
      "coreWebsitePublishQueue/" + id
    ),

    db.doc(
      "coreWebsiteReviews/" + id
    ),

    db.doc(
      "coreWebsiteConversionPlans/" + id
    ),

    build,

    build
      .collection("artifacts")
      .doc("architecture-v1"),

    root,

    root
      .collection("_releases")
      .doc(id)
  );

  const input =
    candidate.get("input");

  const s = release.data();

  /* ========================================
     VERIFY ORIGINAL APPROVED SOURCE AND
     PRODUCTION CONVERSION IDENTITY
     ======================================== */

  if (
    !input ||

    !s ||

    !validCount(s.count) ||

    input.image !== image ||

    candidate.get("status") !==
      "converted" ||

    candidate.get(
      "deploymentAuthorised"
    ) !== false ||

    candidate.get("outputPath") !==
      row.ref.path ||

    candidate.get("outputDigest") !==
      d.digest ||

    input.releasePath !==
      release.ref.path ||

    input.root !== root.path ||

    [
      "owner",
      "project",
      "job",
      "mode",
      "receipt"
    ].some(
      (k) =>
        [
          s[k],
          input[k],
          queue.get(k),
          review.get(k),
          plan.get(k)
        ].some(
          (v) => v !== d[k]
        )
    ) ||

    [
      s.reviewId,

      input.reviewId,

      queue.get("reviewId"),

      plan.get("reviewId"),

      binding.get("reviewId")
    ].some(
      (v) => v !== id
    ) ||

    review.get("state") !==
      "approved" ||

    review.get("createdAt") !==
      s.approvedAt ||

    queue.get("status") !==
      "production_checks_passed" ||

    queue.get("productionCheck") !==
      input.productionCheck ||

    [
      s.digest,

      input.sourceDigest,

      queue.get("checkedDigest"),

      plan.get("sourceDigest"),

      binding.get("sourceDigest")
    ].some(
      (v) => v !== d.sourceDigest
    ) ||

    s.base !== d.base ||

    job.get(
      "workflow.receipts.generate"
    ) !== d.base ||

    plan.get(
      "deploymentAuthorised"
    ) !== false ||

    plan.get("status") !==
      "planned" ||

    plan.get("fingerprint") !==
      d.fingerprint ||

    input.fingerprint !==
      d.fingerprint ||

    design.get("digest") !==
      input.architecture ||

    plan.get("architecture") !==
      input.architecture ||

    env.get("owner") !== d.owner ||

    env.get("project") !== d.project ||

    ![
      "registered",
      "active"
    ].includes(
      env.get("status")
    ) ||

    [
      env.get("schemaId"),

      binding.get("schemaId"),

      input.databaseSchemaId,

      plan.get("databaseSchemaId")
    ].some(
      (v) => v !== d.databaseSchemaId
    )
  ) {
    return null;
  }

  /* RETURN VERIFIED WEBSITE AUTHORITIES */

  return {
    release:
      release.ref,

    s,

    pages:
      design.get("design.screens"),

    pack:
      job.get(
        "workflow.receipts.packageDemo"
      )
  };
}

/* ==========================================
   IDENTIFY WEBSITE SOURCE CHUNK REFERENCES
   ========================================== */

function refs(
  ref,
  n
) {
  return Array.from(
    {
      length: n
    },

    (_, i) =>
      ref
        .collection("chunks")
        .doc(String(i))
  );
}

/* ==========================================
   RECONSTRUCT AND VERIFY CONVERTED WEBSITE
   ========================================== */

export function rebuild(
  d,
  original,
  converted,
  auth,
  api
) {
  /* ========================================
     INDEPENDENTLY REPEAT SOURCE CONVERSION

     Reconstruct the expected production
     package using the original approved
     website source.
     ======================================== */

  const expected =
    api.convertWebsiteSource(
      auth.s,
      original,
      auth.pages,
      auth.pack
    );

  /* ========================================
     VERIFY COMPLETE CONVERSION RESULT
     ======================================== */

  if (
    Object.entries(
      expected.manifest
    ).some(
      ([k, v]) =>
        !isDeepStrictEqual(
          d[k],
          v
        )
    ) ||

    expected.parts.length !==
      converted.length ||

    expected.parts.some(
      (part, i) =>
        !part.equals(
          converted[i]
        )
    )
  ) {
    throw Error(
      "Conversion mismatch"
    );
  }

  /* ========================================
     VERIFY PRODUCTION SOURCE MANIFEST
     ======================================== */

  const entries = verifySource(
    d,
    converted,
    true
  );

  const bytes =
    Buffer.concat(converted);

  const files = new Map();

  let offset = 0;

  /* ========================================
     RECONSTRUCT INDIVIDUAL WEBSITE FILES
     ======================================== */

  for (
    const {
      path,
      size
    } of entries
  ) {
    const text = bytes.toString(
      "utf8",
      offset,
      offset + size
    );

    offset += size;

    /* ======================================
       DETECT COMMON EMBEDDED CREDENTIALS

       Production credentials must be supplied
       through authorised runtime configuration.
       ====================================== */

    if (
      /-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(?:sk[-_]|whsec_)[\w-]{16,}|(?:password|secret|apiKey)\s*[:=]\s*["'][^"']+["']/i.test(
        text
      )
    ) {
      throw Error(
        "Possible embedded credential"
      );
    }

    files.set(
      path,
      text
    );
  }

  return files;
}

/* ==========================================
   PROCESS ONE CONVERTED WEBSITE
   ========================================== */

export async function checkConverted(
  db,
  image,
  signal,
  api
) {
  signal.throwIfAborted();

  const collection = db.collection(
    "coreWebsiteProductionSources"
  );

  const token = randomUUID();

  /* ========================================
     CLAIM AVAILABLE PRODUCTION TEST
     ======================================== */

  const claim =
    await db.runTransaction(
      async (tx) => {
        const now = Date.now();

        /* ====================================
           RECOVER INTERRUPTED WEBSITE TESTS
           ==================================== */

        const expired = await tx.get(
          collection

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
              collection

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
           VERIFY PLATFORM OPERATING STATUS
           ==================================== */

        const flags = await tx.get(
          db.doc(
            "settings/coreEngines"
          )
        );

        const platform = await tx.get(
          db.doc(
            "settings/platform"
          )
        );

        if (
          !platform.exists ||

          platform.get("maintenance") ||

          platform.get("demosPaused") ||

          !flags.get("core") ||

          !flags.get("website")
        ) {
          return {
            state: "disabled"
          };
        }

        const d = row.data();

        const attempts =
          d.attempts ?? 0;

        /* ====================================
           VERIFY CUSTOMER AND SOURCE AUTHORITY
           ==================================== */

        const auth = await authority(
          db,
          tx,
          row,
          image,
          api
        );

        /* ====================================
           PREVENT UNLIMITED EXECUTION ATTEMPTS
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
           RESERVE CONVERTED WEBSITE TEST

           Maximum worker reservation period
           is eight minutes.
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

            updated: now
          }
        );

        return {
          state: running,

          ref: row.ref,

          d,

          auth,

          leaseUntil
        };
      }
    );

  if (claim.state !== running) {
    return claim;
  }

  const {
    ref,
    d,
    auth,
    leaseUntil
  } = claim;

  /* ========================================
     EXECUTE CONVERTED WEBSITE CHECKS
     ======================================== */

  let reason =
    "runner_error";

  let originals;

  let outputs;

  try {
    /* RETRIEVE ORIGINAL APPROVED SOURCE */

    originals = await db.getAll(
      ...refs(
        auth.release,
        auth.s.count
      )
    );

    /* RETRIEVE CONVERTED PRODUCTION SOURCE */

    outputs = await db.getAll(
      ...refs(
        ref,
        d.count
      )
    );

    reason = "source_review";

    /* ======================================
       VERIFY PRODUCTION SOURCE INTEGRITY
       ====================================== */

    const files = rebuild(
      d,

      originals.map(
        (x) => x.get("data")
      ),

      outputs.map(
        (x) => x.get("data")
      ),

      auth,

      api
    );

    reason = "runner_error";

    /* ======================================
       CONTROL EXECUTION TIME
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
       EXECUTE ISOLATED WEBSITE TESTING

       Existing isolated execution service
       handles TypeScript checks, production
       builds and website tests.
       ====================================== */

    const result =
      await api.isolatedCheck(
        image,
        d.base
      )({
        files,

        digest:
          d.digest,

        signal:
          stop
      });

    stop.throwIfAborted();

    /* ======================================
       VERIFY TEST RESULT AND SOURCE IDENTITY
       ====================================== */

    reason =
      result.digest === d.digest &&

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
    async (tx) => {
      const row = await tx.get(ref);

      const latest = row.data();

      /* ====================================
         PREVENT STALE WORKER APPROVAL
         ==================================== */

      if (
        !latest ||

        latest.status !== running ||

        latest.token !== token ||

        latest.leaseUntil !== leaseUntil ||

        Date.now() >= leaseUntil
      ) {
        return {
          state: "lost"
        };
      }

      let outcome = reason;

      /* ====================================
         RECHECK CUSTOMER AND PAYMENT ACCESS
         ==================================== */

      const current = await authority(
        db,
        tx,
        row,
        image,
        api
      );

      if (
        !current ||

        !isDeepStrictEqual(
          current.s,
          auth.s
        ) ||

        current.pack !== auth.pack ||

        !isDeepStrictEqual(
          current.pages,
          auth.pages
        ) ||

        Object.keys(d).some(
          (k) =>
            ![
              "status",
              "attempts",
              "updated",
              "leaseUntil",
              "token"
            ].includes(k) &&

            !isDeepStrictEqual(
              d[k],
              latest[k]
            )
        )
      ) {
        outcome = "authority_changed";
      }

      /* ====================================
         CONFIRM WEBSITE FILES DID NOT CHANGE
         DURING TEST EXECUTION
         ==================================== */

      if (outcome === "passed") {
        for (
          const group of [
            originals,
            outputs
          ]
        ) {
          const fresh = await tx.getAll(
            ...group.map(
              (x) => x.ref
            )
          );

          if (
            fresh.some(
              (x, i) =>
                !x.updateTime?.isEqual(
                  group[i].updateTime
                )
            )
          ) {
            outcome =
              "source_changed";
          }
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
         DETERMINE FINAL QUALITY STATUS
         ==================================== */

      const passed =
        outcome === "passed";

      const status = passed
        ? "converted_checks_passed"

        : outcome === "runner_error" &&
          latest.attempts < 3

          ? waiting

          : "held";

      /* ====================================
         STORE PERMANENT QUALITY CHECK HISTORY
         ==================================== */

      tx.create(
        ref
          .collection("convertedChecks")
          .doc(token),

        {
          image,

          reason:
            outcome,

          digest:
            d.digest,

          sourceDigest:
            d.sourceDigest,

          receipt:
            d.receipt,

          checkedAt:
            now
        }
      );

      /* ====================================
         UPDATE PRODUCTION WEBSITE STATUS

         Deployment remains unauthorised until
         hosting and remaining release checks
         have been completed.
         ==================================== */

      tx.update(
        ref,
        {
          status,

          reason:
            outcome,

          updated:
            now,

          token:
            null,

          leaseUntil:
            null,

          convertedCheck:
            token,

          checkedDigest:
            passed
              ? d.digest
              : null,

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
   START DEDICATED CONVERTED WEBSITE WORKER
   ========================================== */

async function start(
  image,
  signal
) {
  /* ========================================
     VERIFY ISOLATED LINUX ENVIRONMENT
     ======================================== */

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

  /* ========================================
     VERIFY ROOTLESS CONTAINER OPERATION
     AND PINNED TEST IMAGE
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
      "Unverified runner"
    );
  }

  /* ========================================
     LOAD STOCKAI WEBSITE ENGINE SERVICES
     ======================================== */

  const {
    poll,
    preflight
  } = await loadService({
    conversion: true
  });

  const {
    database
  } = await import(
    "../src/lib/store.ts"
  );

  /* ========================================
     LOAD PRODUCTION VERIFICATION FUNCTIONS
     ======================================== */

  const api = {
    ...await import(
      "../src/lib/productionAccess.ts"
    ),

    ...await import(
      "../src/lib/convertWebsiteSource.ts"
    ),

    ...await import(
      "./isolatedChecks.ts"
    )
  };

  /* ========================================
     VERIFY TESTING INFRASTRUCTURE
     ======================================== */

  await preflight(
    image,
    signal
  );

  const db = database();

  try {
    await poll(
      signal,

      () =>
        checkConverted(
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
        "Converted website checker could not start"
      );

      process.exitCode = 1;
    }
  }
}
