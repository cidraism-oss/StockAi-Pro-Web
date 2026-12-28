import {
  repairTarget,
  repairSource,
  saveRepair
} from "./websiteRevisionRepair.mjs";

import { randomUUID } from "node:crypto";

import { execFileSync } from "node:child_process";

import { pathToFileURL } from "node:url";

import {
  websiteRevisionAccess
} from "../src/lib/websiteRevisionAccess.mjs";

import {
  hash
} from "../src/lib/previewAccess.mjs";

import {
  loadService
} from "./startWebsite.mjs";

/* ==========================================
   STOCKAI CORE
   WEBSITE REVISION QUALITY WORKER
   ========================================== */

const {
  preflight,
  poll
} = await loadService();

const {
  database
} = await import("../src/lib/store.ts");

const {
  isolatedCheck
} = await import("./isolatedChecks.ts");

const {
  inspectSources,
  shield
} = await import("../src/lib/sourceInspection.ts");

const {
  inspect
} = await import("../src/lib/buildGuard.ts");

const {
  safeId
} = await import("../src/lib/projectFinance.ts");

const {
  validId
} = await import("../src/lib/engineQueue.ts");

const {
  mounted
} = await import("../src/lib/voiceWorker.ts");

const {
  widget,
  widgetPath
} = await import("../src/lib/voiceWidget.ts");

/* ==========================================
   RECONSTRUCT WEBSITE CANDIDATE
   ========================================== */

export function unpackCandidate(
  c,
  chunks
) {
  if (
    !Number.isSafeInteger(c.bytes) ||

    c.bytes < 1 ||

    c.bytes > shield.totalBytes ||

    c.count !== Math.ceil(
      c.bytes / 400000
    ) ||

    chunks.length !== c.count ||

    !Array.isArray(c.manifest) ||

    !c.manifest.length ||

    c.manifest.length > shield.count ||

    !/^source-v1-[a-f0-9]{64}$/.test(c.base)
  ) {
    throw Error("Invalid manifest");
  }

  const data = Buffer.concat(
    chunks.map((chunk, i) => {
      const bytes = chunk.get("data");

      if (
        !Buffer.isBuffer(bytes) ||

        bytes.length !== Math.min(
          400000,
          c.bytes - i * 400000
        )
      ) {
        throw Error("Invalid chunk");
      }

      return bytes;
    })
  );

  const files = new Map();

  let offset = 0;

  /* Validate every source file */

  for (const {
    path,
    size
  } of c.manifest) {
    if (
      typeof path !== "string" ||

      files.has(path) ||

      !Number.isSafeInteger(size) ||

      size < 1 ||

      size > shield.fileBytes ||

      offset + size > data.length
    ) {
      throw Error("Invalid file");
    }

    const bytes = data.subarray(
      offset,
      offset + size
    );

    const text = bytes.toString("utf8");

    if (!Buffer.from(text).equals(bytes)) {
      throw Error("Invalid encoding");
    }

    files.set(path, text);

    offset += size;
  }

  /* ========================================
     SOURCE AND ASSISTANT INTEGRITY
     ======================================== */

  if (
    offset !== data.length ||

    hash(
      JSON.stringify([
        c.base,
        [...files]
      ])
    ) !== c.digest ||

    files.get(widgetPath) !== widget ||

    !mounted(
      files.get("src/app/layout.tsx") ?? ""
    ) ||

    inspectSources(files).length
  ) {
    throw Error(
      "Candidate failed inspection"
    );
  }

  return files;
}

/* ==========================================
   QUALITY VERIFICATION AND REPAIR WORKER
   ========================================== */

export async function checkNext(
  db,
  mode,
  image,
  signal,
  check = isolatedCheck,
  provider
) {
  signal.throwIfAborted();

  if (
    !["test", "live"].includes(mode) ||

    !/^[a-f0-9]{64}$/.test(image)
  ) {
    throw Error(
      "Invalid worker configuration"
    );
  }

  const queue = db
    .collection("coreWebsiteRevisions")
    .where("mode", "==", mode);

  const token = randomUUID();

  /* ========================================
     TRANSACTIONAL WORKFLOW MANAGEMENT
     ======================================== */

  async function step(
    claim,
    outcome,
    target = null,
    revised = null
  ) {
    return db.runTransaction(
      async (tx) => {
        const [
          flags,
          platform,
          guard
        ] = await tx.getAll(
          db.doc("settings/coreEngines"),

          db.doc("settings/platform"),

          db.doc("settings/buildGuard")
        );

        /* Platform operational controls */

        if (
          flags.get("core") !== true ||

          flags.get("website") !== true ||

          platform.get("maintenance") === true ||

          platform.get("demosPaused") === true
        ) {
          return {
            state: "disabled"
          };
        }

        /* ====================================
           FIND AVAILABLE OR INTERRUPTED WORK
           ==================================== */

        const row = claim
          ? await tx.get(claim.ref)

          : (
              (
                await tx.get(
                  queue
                    .where(
                      "status",
                      "==",
                      "checking"
                    )
                    .where(
                      "leaseUntil",
                      "<=",
                      Date.now()
                    )
                    .orderBy("leaseUntil")
                    .limit(1)
                )
              ).docs[0] ??

              (
                await tx.get(
                  queue
                    .where(
                      "status",
                      "==",
                      "assembled"
                    )
                    .where(
                      "updated",
                      "<=",
                      Date.now()
                    )
                    .orderBy("updated")
                    .limit(1)
                )
              ).docs[0]
            );

        const d = row?.data();

        if (!d) {
          return {
            state: claim ? "lost" : "idle"
          };
        }

        /* ====================================
           VERIFY CURRENT WORKER CLAIM
           ==================================== */

        if (
          claim &&
          (
            d.status !== "checking" ||

            d.token !== token ||

            d.leaseUntil !== claim.until ||

            claim.until <= Date.now()
          )
        ) {
          return {
            state: "lost"
          };
        }

        const {
          ref,
          id
        } = row;

        /* Safe worker completion */

        const finish = (
          status,
          reason,
          delay = 0
        ) => {
          tx.update(ref, {
            status,

            reason,

            updated: Date.now() + delay,

            token: null,

            leaseUntil: null
          });

          return {
            state: status
          };
        };

        const {
          owner,
          job,
          project,
          candidateId,
          sourceReceipt,
          candidateDigest
        } = d;

        /* Prevent uncertain duplicate AI costs */

        if (
          !claim &&
          d.repairPending
        ) {
          return finish(
            "held",
            "repair_outcome_unknown"
          );
        }

        const repairs =
          d.repairAttempts ?? 0;

        const attempts =
          d.checkAttempts ?? 0;

        /* ====================================
           VALIDATE CANDIDATE AND RETRY LIMITS
           ==================================== */

        if (
          !validId(job) ||

          !safeId(owner) ||

          !safeId(project) ||

          !safeId(candidateId) ||

          !safeId(d.planningRun) ||

          !Number.isInteger(repairs) ||

          repairs < 0 ||

          repairs > 2 ||

          d.mode !== mode ||

          d.reviewId !== id ||

          id !== hash(
            JSON.stringify([
              mode,
              owner,
              project,
              job,
              sourceReceipt
            ])
          ) ||

          !Number.isSafeInteger(attempts) ||

          attempts < 0 ||

          (!claim && attempts >= 3)
        ) {
          return finish(
            "held",
            "invalid_record_or_check_limit"
          );
        }

        /* ====================================
           RETRIEVE CANDIDATE AND REVIEW
           ==================================== */

        const candidate = ref
          .collection("candidates")
          .doc(candidateId);

        const [
          snapshot,
          review,
          build
        ] = await tx.getAll(
          candidate,

          db.doc(
            "coreWebsiteReviews/" + id
          ),

          db.doc(
            "coreBuildJobs/" + job
          )
        );

        const c = snapshot.data();

        /* ====================================
           VERIFY CUSTOMER REVISION PERMISSION
           ==================================== */

        const preview =
          await websiteRevisionAccess(
            db,
            tx,
            job,
            owner
          );

        if (
          !preview ||

          preview.reviewId !== id ||

          preview.used + 1 !== d.round ||

          preview.used >= preview.limit
        ) {
          return finish(
            "held",
            "allowance_changed"
          );
        }

        /* Verify unpaid preview identity */

        if (
          preview.unpaid &&
          (
            review.get("previewDigest") !==
              preview.account.get("digest") ||

            review.get("previewVersion") !==
              preview.account.get("version") ||

            review.get("requestedRound") !==
              d.round
          )
        ) {
          return finish(
            "held",
            "preview_request_changed"
          );
        }

        /* ====================================
           VERIFY WEBSITE OWNERSHIP AND VERSION
           ==================================== */

        if (
          !c ||

          preview.receipt !== sourceReceipt ||

          preview.mode !== mode ||

          preview.project !== project ||

          c.base !==
            build.get(
              "workflow.receipts.generate"
            ) ||

          c.digest !== candidateDigest ||

          c.planningRun !== d.planningRun ||

          (
            candidateId !== d.planningRun &&
            c.repairRun !== candidateId
          ) ||

          c.sourceReceipt !== sourceReceipt ||

          c.round !== d.round ||

          c.notesHash !== d.notesHash ||

          c.owner !== owner ||

          c.job !== job ||

          c.mode !== mode ||

          c.project !== project ||

          (
            claim &&
            (
              claim.c.digest !== c.digest ||

              claim.c.planningRun !==
                d.planningRun ||

              claim.id !== candidateId ||

              JSON.stringify(
                claim.changes
              ) !== JSON.stringify(d.changes) ||

              !snapshot.updateTime.isEqual(
                claim.version
              )
            )
          )
        ) {
          return finish(
            "held",
            "candidate_context_changed"
          );
        }

        /* ====================================
           SECURITY AND RESTRICTION CHECKS
           ==================================== */

        const notes = review.get("notes");

        const rules =
          guard.get("rules") ?? [];

        if (
          review.get("state") !==
            "changes_requested" ||

          review.get("owner") !== owner ||

          review.get("project") !== project ||

          review.get("job") !== job ||

          review.get("mode") !== mode ||

          review.get("receipt") !==
            sourceReceipt ||

          typeof notes !== "string" ||

          !notes.trim() ||

          notes.length > 3000 ||

          hash(notes) !== d.notesHash ||

          !Array.isArray(rules) ||

          rules.some(
            (r) =>
              typeof r?.phrase !== "string" ||

              !r.phrase.trim() ||

              ![
                "block",
                "review"
              ].includes(r.action)
          ) ||

          inspect(notes, rules).action !==
            "allow" ||

          !Array.isArray(d.changes) ||

          !d.changes.length ||

          d.changes.some(
            (x) =>
              typeof x?.instruction !==
                "string" ||

              !x.instruction.trim() ||

              x.instruction.length > 600 ||

              inspect(
                x.instruction,
                rules
              ).action !== "allow"
          )
        ) {
          return finish(
            "held",
            "review_or_policy_changed"
          );
        }

        const now = Date.now();

        /* ====================================
           CLAIM EXCLUSIVE TESTING RIGHTS
           ==================================== */

        if (!claim) {
          const until = now + 480000;

          tx.update(ref, {
            status: "checking",

            token,

            leaseUntil: until,

            updated: now,

            checkAttempts: attempts + 1,

            reason: null
          });

          return {
            state: "checking",

            ref,

            candidate,

            c,

            until,

            id: candidateId,

            changes: d.changes,

            version: snapshot.updateTime
          };
        }

        if (now >= claim.until) {
          return {
            state: "lost"
          };
        }

        /* ====================================
           RESERVE AUTOMATIC AI REPAIR
           ==================================== */

        if (outcome === "reserve") {
          if (
            repairs >= 2 ||

            d.repairPending ||

            claim.until - now < 65000
          ) {
            return finish(
              "held",
              "repair_limit_or_timeout"
            );
          }

          tx.update(ref, {
            repairAttempts: repairs + 1,

            repairPending: token,

            updated: now
          });

          return {
            state: "reserved"
          };
        }

        /* ====================================
           RECORD QUALITY AND REPAIR HISTORY
           ==================================== */

        tx.create(
          ref.collection("qualityRuns")
            .doc(token),

          {
            candidateId,

            digest: c.digest,

            base: c.base,

            image,

            mode,

            outcome,

            target,

            checkedAt: now,

            attempt: attempts
          }
        );

        /* ====================================
           SAVE SUCCESSFULLY REPAIRED CANDIDATE
           ==================================== */

        if (
          outcome === "repaired" &&

          revised &&

          d.repairPending === token
        ) {
          saveRepair(
            tx,
            claim,
            revised,
            token,
            now
          );

          return {
            state: "assembled"
          };
        }

        /* Temporary runner failure */

        if (
          outcome === "runner_error" &&
          attempts < 3
        ) {
          return finish(
            "assembled",

            outcome,

            attempts * 60000
          );
        }

        /* Hold failed candidates */

        if (outcome !== "passed") {
          return finish(
            "held",
            outcome
          );
        }

        /* ====================================
           APPROVE SUCCESSFUL QUALITY RESULT
           ==================================== */

        tx.update(ref, {
          status: "quality_passed",

          qualityRun: token,

          checkedDigest: c.digest,

          updated: now,

          token: null,

          leaseUntil: null,

          reason: null
        });

        return {
          state: "quality_passed"
        };
      }
    );
  }

  /* ========================================
     CLAIM NEXT WEBSITE CANDIDATE
     ======================================== */

  const claim = await step();

  if (claim.state !== "checking") {
    return claim;
  }

  const {
    c,
    candidate
  } = claim;

  if (
    !Number.isInteger(c.count) ||

    c.count < 1 ||

    c.count > 20
  ) {
    return step(
      claim,
      "invalid_candidate"
    );
  }

  let outcome = "runner_error";

  let target = null;

  let revised = null;

  try {
    /* ======================================
       RETRIEVE CANDIDATE SOURCE CHUNKS
       ====================================== */

    const chunks = await db.getAll(
      ...Array.from(
        {
          length: c.count
        },

        (_, i) =>
          candidate
            .collection("chunks")
            .doc(String(i))
      )
    );

    let files;

    try {
      files = unpackCandidate(
        c,
        chunks
      );
    } catch {
      return step(
        claim,
        "invalid_candidate"
      );
    }

    /* ======================================
       ISOLATED WEBSITE COMPILATION AND TESTS
       ====================================== */

    const ms =
      claim.until - Date.now() - 10000;

    if (ms > 0) {
      const abort = AbortSignal.any([
        signal,

        AbortSignal.timeout(ms)
      ]);

      const result = await check(
        image,
        c.base
      )({
        files,

        digest: c.digest,

        signal: abort
      });

      abort.throwIfAborted();

      outcome =
        result.digest !== c.digest
          ? "digest_mismatch"

          : result.passed === true &&
            Array.isArray(result.errors) &&
            !result.errors.length

            ? "passed"

            : "check_failed";

      /* ====================================
         AUTOMATIC AI ERROR REPAIR
         ==================================== */

      if (
        outcome === "check_failed" &&
        result.passed === false
      ) {
        target = repairTarget(
          result.errors,
          claim.changes,
          files
        );

        if (target) {
          const reserved = await step(
            claim,
            "reserve"
          );

          if (
            reserved.state !== "reserved"
          ) {
            return reserved;
          }

          outcome =
            "repair_outcome_unknown";

          signal.throwIfAborted();

          revised = await repairSource(
            db,

            claim,

            files,

            target,

            token,

            provider
          );

          outcome = revised
            ? "repaired"
            : "repair_rejected";
        }
      }
    }
  } catch {
    signal.throwIfAborted();
  }

  signal.throwIfAborted();

  return step(
    claim,
    outcome,
    target,
    revised
  );
}

/* ==========================================
   DEDICATED QUALITY WORKER SERVICE
   ========================================== */

async function start(
  mode,
  image,
  signal
) {
  if (
    !["test", "live"].includes(mode) ||

    !/^[a-f0-9]{64}$/.test(image ?? "") ||

    process.platform !== "linux" ||

    !process.getuid?.()
  ) {
    throw Error("Invalid runner");
  }

  /* ========================================
     VERIFY ROOTLESS EXECUTION ENVIRONMENT
     ======================================== */

  const podman = (...args) =>
    execFileSync(
      "/usr/bin/podman",

      args,

      {
        encoding: "utf8",

        timeout: 15000,

        env: {
          PATH: "/usr/bin:/bin",

          HOME: process.env.HOME,

          XDG_RUNTIME_DIR:
            process.env.XDG_RUNTIME_DIR
        }
      }
    ).trim();

  if (
    podman(
      "info",
      "--format",
      "{{.Host.Security.Rootless}}"
    ) !== "true" ||

    podman(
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
    throw Error("Unverified runner");
  }

  /* ========================================
     VERIFY TESTING RUNNER
     ======================================== */

  await preflight(
    image,
    signal
  );

  const db = database();

  let verified = performance.now();

  try {
    await poll(
      signal,

      async () => {
        if (
          performance.now() - verified >=
          1800000
        ) {
          await preflight(
            image,
            signal
          );

          verified = performance.now();
        }

        return checkNext(
          db,
          mode,
          image,
          signal
        );
      }
    );
  } finally {
    await db.terminate();
  }
}

/* ==========================================
   STARTUP AND GRACEFUL SHUTDOWN
   ========================================== */

if (
  process.argv[1] &&

  pathToFileURL(
    process.argv[1]
  ).href === import.meta.url
) {
  const stop = new AbortController();

  const drain = () => stop.abort();

  process.on("SIGINT", drain);

  process.on("SIGTERM", drain);

  try {
    await start(
      process.argv[2],

      process.argv[3],

      stop.signal
    );
  } catch {
    if (!stop.signal.aborted) {
      console.error(
        "Revision worker stopped. Check runner and database configuration."
      );

      process.exitCode = 1;
    }
  } finally {
    process.off("SIGINT", drain);

    process.off("SIGTERM", drain);
  }
}
