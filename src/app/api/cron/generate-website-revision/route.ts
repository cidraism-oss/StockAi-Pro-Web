import { randomUUID } from "node:crypto";

import { FieldValue } from "firebase-admin/firestore";

import { database } from "@/lib/store";

import { routes } from "@/lib/aiProviders";

import { validId } from "@/lib/engineQueue";

import { safeId } from "@/lib/projectFinance";

import { hash } from "@/lib/previewAccess.mjs";

import { inspect } from "@/lib/buildGuard";

import {
  revisionInput,
  readRevisionInput,
  validRules
} from "@/lib/revisionInput";

import {
  generateRevisionFile,
  revisionRequestId
} from "@/lib/websiteRevisionSource";

export const dynamic = "force-dynamic";

export const runtime = "nodejs";

export const maxDuration = 90;

/* ==========================================
   STOCKAI CORE
   AUTOMATED WEBSITE REGENERATION WORKER
   ========================================== */

function reply(
  state: string,
  status = 200
) {
  return Response.json(
    { state },
    {
      status,
      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;

  if (
    !secret ||
    req.headers.get("authorization") !==
      "Bearer " + secret
  ) {
    return reply("unauthorized", 401);
  }

  const mode = new URL(req.url)
    .searchParams.get("mode");

  if (mode !== "test" && mode !== "live") {
    return reply("invalid_mode", 400);
  }

  try {
    const db = database();

    const token = randomUUID();

    const queue = db
      .collection("coreWebsiteRevisions")
      .where("mode", "==", mode);

    /* ======================================
       CLAIM NEXT WEBSITE MODIFICATION
       ====================================== */

    const claim = await db.runTransaction(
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

        if (
          flags.get("core") !== true ||
          flags.get("website") !== true ||
          platform.get("maintenance") === true ||
          platform.get("demosPaused") === true
        ) {
          return {
            state: "paused"
          };
        }

        const now = Date.now();

        /* Find interrupted or planned work */

        const row =
          (
            await tx.get(
              queue
                .where("status", "==", "generating")
                .where("leaseUntil", "<=", now)
                .orderBy("leaseUntil")
                .limit(1)
            )
          ).docs[0] ??

          (
            await tx.get(
              queue
                .where("status", "==", "planned")
                .where("updated", "<=", now)
                .orderBy("updated")
                .limit(1)
            )
          ).docs[0];

        if (!row) {
          return {
            state: "idle"
          };
        }

        const ref = row.ref;

        /* Safe processing hold */

        function hold(reason: string) {
          tx.update(ref, {
            status: "held",
            reason,
            token: null,
            leaseUntil: null,
            updated: now
          });

          return {
            state: "held"
          };
        }

        const d = row.data();

        /* An interrupted AI request may
           already have incurred a charge. */

        if (d.status === "generating") {
          return hold(
            "generation_outcome_unknown"
          );
        }

        const {
          owner,
          project,
          job,
          sourceReceipt,
          notesHash,
          changes,
          planningRun
        } = d;

        const index = d.generatedCount ?? 0;

        const attempts = d.fileAttempts ?? 0;

        /* ====================================
           VALIDATE GENERATION RECORD
           ==================================== */

        if (
          !validId(job) ||

          !safeId(owner) ||

          !safeId(project) ||

          d.mode !== mode ||

          d.reviewId !== row.id ||

          !safeId(planningRun) ||

          typeof sourceReceipt !== "string" ||

          !/^package-v1-[a-f0-9]{64}$/.test(
            sourceReceipt
          ) ||

          row.id !== hash(
            JSON.stringify([
              mode,
              owner,
              project,
              job,
              sourceReceipt
            ])
          ) ||

          !Array.isArray(changes) ||

          !Number.isSafeInteger(index) ||

          index < 0 ||

          index >= changes.length ||

          !Number.isSafeInteger(attempts) ||

          attempts < 0 ||

          attempts >= 3
        ) {
          return hold(
            "invalid_generation_record"
          );
        }

        /* ====================================
           SELECT REPLACEMENT STORAGE LOCATION
           ==================================== */

        const target = ref
          .collection("replacements")
          .doc(String(index));

        const [
          review,
          plan,
          existing
        ] = await tx.getAll(
          db.doc(
            "coreWebsiteReviews/" + row.id
          ),

          ref.collection("planningRuns")
            .doc(planningRun),

          target
        );

        /* Prevent duplicate replacement files */

        if (existing.exists) {
          return hold("replacement_conflict");
        }

        /* ====================================
           VALIDATE CUSTOMER AND PLANNING DATA
           ==================================== */

        if (
          plan.get("valid") !== true ||

          plan.get("outcome") !== "planned" ||

          plan.get("notesHash") !== notesHash ||

          plan.get("sourceReceipt") !==
            sourceReceipt ||

          review.get("state") !==
            "changes_requested" ||

          review.get("receipt") !==
            sourceReceipt ||

          [plan, review].some(
            (s) =>
              s.get("owner") !== owner ||
              s.get("project") !== project ||
              s.get("job") !== job ||
              s.get("mode") !== mode
          ) ||

          typeof review.get("notes") !==
            "string" ||

          hash(review.get("notes")) !==
            notesHash
        ) {
          return hold(
            "review_or_plan_changed"
          );
        }

        /* ====================================
           VERIFY CURRENT REVISION PERMISSION
           ==================================== */

        const verified = await revisionInput(
          db,
          tx,
          review,
          row
        );

        if (!verified?.allowed) {
          return hold("allowance_changed");
        }

        /* Recheck content restrictions */

        const rules = guard.get("rules") ?? [];

        if (!validRules(rules)) {
          return hold("invalid_rules");
        }

        if (
          inspect(
            verified.notes,
            rules
          ).action !== "allow"
        ) {
          return hold("policy_review");
        }

        /* Select configured AI provider */

        const route = routes("repair")[0];

        const leaseUntil = now + 120000;

        /* Claim exclusive processing rights */

        tx.update(ref, {
          status: "generating",
          token,
          leaseUntil,
          updated: now,
          fileAttempts: attempts + 1,
          reason: null
        });

        return {
          state: "generating",

          ref,
          target,
          owner,
          project,
          job,
          sourceReceipt,
          changes,

          sourceFileCount: d.sourceFileCount,

          planningRun,
          notesHash,
          index,
          rules,
          route,
          leaseUntil,

          attempts: attempts + 1,

          checks: [
            review,
            verified.account,
            plan,
            guard,
            flags,
            platform
          ]
        };
      }
    );

    if (!claim.ref) {
      return reply(claim.state);
    }

    /* ======================================
       RETRIEVE LATEST VERIFIED WEBSITE SOURCE
       ====================================== */

    const {
      ref,
      target,
      owner,
      project,
      job,
      sourceReceipt,
      changes,
      index
    } = claim;

    let result:
      | Awaited<
          ReturnType<typeof generateRevisionFile>
        >
      | undefined;

    let failure = "invalid_source_or_plan";

    let requestId = "";

    try {
      const files = await readRevisionInput(
        db,

        job,

        {
          owner,
          project,
          mode
        },

        sourceReceipt
      );

      if (
        files.size !== claim.sourceFileCount
      ) {
        throw Error("Source count changed");
      }

      const input = {
        files,
        sourceReceipt,
        changes,
        rules: claim.rules
      };

      /* Validate unique request identity */

      requestId = revisionRequestId(
        input,
        index
      );

      if (
        claim.leaseUntil - Date.now() < 60000
      ) {
        throw Error("Expired claim");
      }

      failure = "generation_outcome_unknown";

      /* ====================================
         GENERATE COMPLETE REPLACEMENT FILE
         ==================================== */

      result = await generateRevisionFile(
        input,
        index,
        claim.route
      );
    } catch {
      // An uncertain provider outcome
      // requires reconciliation.
    }

    const output = result;

    /* ======================================
       TRANSACTIONAL SOURCE AND COST STORAGE
       ====================================== */

    const state = await db.runTransaction(
      async (tx) => {
        const run = ref
          .collection("generationRuns")
          .doc(token);

        const [
          row,
          prior,
          existing
        ] = await tx.getAll(
          ref,
          run,
          target
        );

        /* Prevent duplicate usage records */

        if (prior.exists) {
          return "recorded";
        }

        const current = await tx.getAll(
          ...claim.checks.map(
            (s) => s.ref
          )
        );

        const verified = await revisionInput(
          db,
          tx,
          current[0],
          row
        );

        const now = Date.now();

        /* Check current worker ownership */

        const owns =
          row.get("status") === "generating" &&
          row.get("token") === token;

        /* ====================================
           REVALIDATE SOURCE AND PERMISSIONS
           ==================================== */

        const valid =
          owns &&

          !existing.exists &&

          row.get("leaseUntil") ===
            claim.leaseUntil &&

          claim.leaseUntil > now &&

          row.get("planningRun") ===
            claim.planningRun &&

          row.get("sourceFileCount") ===
            claim.sourceFileCount &&

          row.get("notesHash") ===
            claim.notesHash &&

          row.get("sourceReceipt") ===
            sourceReceipt &&

          row.get("owner") === owner &&

          row.get("project") === project &&

          row.get("job") === job &&

          row.get("mode") === mode &&

          (
            row.get("generatedCount") ?? 0
          ) === index &&

          JSON.stringify(
            row.get("changes")
          ) === JSON.stringify(changes) &&

          verified?.allowed === true &&

          current.every((s, i) => {
            const before =
              claim.checks[i].updateTime;

            return before
              ? s.updateTime?.isEqual(before)
              : !s.exists;
          });

        const usage = output?.usage ?? null;

        /* ====================================
           STORE GENERATION EXECUTION HISTORY
           ==================================== */

        tx.create(run, {
          owner,
          project,
          job,
          mode,
          sourceReceipt,
          index,
          requestId,
          usage,

          outcome: output?.state ?? failure,

          valid,

          created: now
        });

        /* ====================================
           RECORD AI PROVIDER EXPENDITURE
           ==================================== */

        if (usage) {
          const counters = {
            tokens: FieldValue.increment(
              usage.incoming +
              usage.outgoing
            ),

            costCents: FieldValue.increment(
              usage.costCents
            )
          };

          const key = hash(
            JSON.stringify([
              owner,
              project,
              mode
            ])
          );

          tx.update(
            db.doc(
              "coreBuildJobs/" + job
            ),

            counters
          );

          tx.set(
            db.doc(
              "coreProjectUsage/" + key
            ),

            {
              owner,
              project,
              mode,

              ...counters,

              updated: now
            },

            {
              merge: true
            }
          );
        }

        /* Protect newer worker ownership */

        if (!owns) {
          return "lost";
        }

        /* ====================================
           CONTROL WORKFLOW PROGRESSION
           ==================================== */

        function finish(
          status: string,
          reason: string,
          delay = 0,
          saved = false
        ) {
          tx.update(ref, {
            status,

            reason,

            updated: now + delay,

            token: null,

            leaseUntil: null,

            ...(saved
              ? {
                  generatedCount: index + 1,
                  fileAttempts: 0
                }
              : {})
          });

          return status;
        }

        /* Source or permissions changed */

        if (!valid) {
          return finish(
            "held",
            "generation_context_changed"
          );
        }

        /* Uncertain generation failure */

        if (!output) {
          return finish(
            "held",
            failure
          );
        }

        /* Recheck request identity */

        if (output.requestId !== requestId) {
          return finish(
            "held",
            "request_mismatch"
          );
        }

        /* ====================================
           CONTROLLED RATE LIMIT RECOVERY
           ==================================== */

        if (output.state === "rate_limited") {
          return claim.attempts >= 3
            ? finish(
                "held",
                "provider_rate_limit"
              )
            : finish(
                "planned",
                "provider_rate_limit",
                60000 * claim.attempts
              );
        }

        /* Invalid or unsupported source */

        if (output.state === "held") {
          return finish(
            "held",
            output.reason
          );
        }

        /* ====================================
           SAVE COMPLETE REPLACEMENT FILE
           ==================================== */

        tx.create(target, {
          ...output.replacement,

          index,

          sourceReceipt,

          planningRun: claim.planningRun,

          generationRun: token,

          created: now
        });

        /* ====================================
           CONTINUE OR COMPLETE GENERATION
           ==================================== */

        return finish(
          index + 1 === changes.length
            ? "generated"
            : "planned",

          "",

          0,

          true
        );
      }
    );

    return reply(state);
  } catch {
    return reply(
      "generation_unavailable",
      503
    );
  }
}
