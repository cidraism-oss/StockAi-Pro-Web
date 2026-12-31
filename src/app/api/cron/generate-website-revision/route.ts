import { randomUUID } from "node:crypto";
import { FieldValue } from "firebase-admin/firestore";
import { database } from "@/lib/store";
import { revisionProvider } from "@/lib/websiteRevisionPlan";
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

    const claim = await db.runTransaction(
      async tx => {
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
          return { state: "paused" };
        }

        const now = Date.now();

        const row = (
          await tx.get(
            queue
              .where("status", "==", "generating")
              .where("leaseUntil", "<=", now)
              .orderBy("leaseUntil")
              .limit(1)
          )
        ).docs[0] ?? (
          await tx.get(
            queue
              .where("status", "==", "planned")
              .where("updated", "<=", now)
              .orderBy("updated")
              .limit(1)
          )
        ).docs[0];

        if (!row) {
          return { state: "idle" };
        }

        const ref = row.ref;

        function hold(reason: string) {
          tx.update(ref, {
            status: "held",
            reason,
            token: null,
            leaseUntil: null,
            updated: now
          });

          return { state: "held" };
        }

        const d = row.data();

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

        if (existing.exists) {
          return hold("replacement_conflict");
        }

        if (
          (
            plan.get("changesHash") !== undefined &&
            plan.get("changesHash") !== hash(
              JSON.stringify(
                changes.map(c => [
                  c.path,
                  c.digest,
                  c.instruction
                ])
              )
            )
          ) ||

          plan.get("valid") !== true ||
          plan.get("outcome") !== "planned" ||
          plan.get("notesHash") !== notesHash ||
          plan.get("sourceReceipt") !== sourceReceipt ||
          review.get("state") !== "changes_requested" ||
          review.get("receipt") !== sourceReceipt ||

          [plan, review].some(
            s =>
              s.get("owner") !== owner ||
              s.get("project") !== project ||
              s.get("job") !== job ||
              s.get("mode") !== mode
          ) ||

          typeof review.get("notes") !== "string" ||
          hash(review.get("notes")) !== notesHash
        ) {
          return hold(
            "review_or_plan_changed"
          );
        }

        const verified = await revisionInput(
          db,
          tx,
          review,
          row
        );

        if (!verified?.allowed) {
          return hold("allowance_changed");
        }

        const rules =
          guard.get("rules") ?? [];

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

        const leaseUntil = now + 120000;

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
        { owner, project, mode },
        sourceReceipt
      );

      if (files.size !== claim.sourceFileCount) {
        throw Error("Source count changed");
      }

      const input = {
        files,
        sourceReceipt,
        changes,
        rules: claim.rules
      };

      requestId = revisionRequestId(
        input,
        index
      );

      if (claim.leaseUntil - Date.now() < 60000) {
        throw Error("Expired claim");
      }

      failure = "generation_outcome_unknown";

      result = await generateRevisionFile(
        input,
        index,

        revisionProvider(
          db,
          ref,
          token,
          claim.leaseUntil,
          claim.checks,
          "repair"
        )
      );
    } catch {
      // Uncertain provider outcomes need review.
    }

    const output = result;

    const state = await db.runTransaction(
      async tx => {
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

        if (prior.exists) {
          return "recorded";
        }

        const current = await tx.getAll(
          ...claim.checks.map(s => s.ref)
        );

        const verified = await revisionInput(
          db,
          tx,
          current[0],
          row
        );

        const now = Date.now();

        const owns =
          row.get("status") === "generating" &&
          row.get("token") === token;

        const valid =
          owns &&
          !existing.exists &&
          row.get("leaseUntil") === claim.leaseUntil &&
          claim.leaseUntil > now &&
          row.get("planningRun") === claim.planningRun &&
          row.get("sourceFileCount") ===
            claim.sourceFileCount &&
          row.get("notesHash") === claim.notesHash &&
          row.get("sourceReceipt") === sourceReceipt &&
          row.get("owner") === owner &&
          row.get("project") === project &&
          row.get("job") === job &&
          row.get("mode") === mode &&
          (row.get("generatedCount") ?? 0) === index &&

          JSON.stringify(row.get("changes")) ===
            JSON.stringify(changes) &&

          verified?.allowed === true &&

          current.every((s, i) => {
            const before =
              claim.checks[i].updateTime;

            return before
              ? s.updateTime?.isEqual(before)
              : !s.exists;
          });

        const usage = output?.usage ?? null;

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

        if (usage) {
          const counters = {
            tokens: FieldValue.increment(
              usage.incoming + usage.outgoing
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
            db.doc("coreBuildJobs/" + job),
            counters
          );

          tx.set(
            db.doc("coreProjectUsage/" + key),
            {
              owner,
              project,
              mode,
              ...counters,
              updated: now
            },
            { merge: true }
          );
        }

        if (!owns) {
          return "lost";
        }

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

            ...(
              saved
                ? {
                    generatedCount: index + 1,
                    fileAttempts: 0
                  }
                : {}
            )
          });

          return status;
        }

        if (!valid) {
          return finish(
            "held",
            "generation_context_changed"
          );
        }

        if (!output) {
          return finish("held", failure);
        }

        if (output.requestId !== requestId) {
          return finish(
            "held",
            "request_mismatch"
          );
        }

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

        if (output.state === "held") {
          return finish(
            "held",
            output.reason
          );
        }

        tx.create(target, {
          ...output.replacement,
          index,
          sourceReceipt,
          planningRun: claim.planningRun,
          generationRun: token,
          created: now
        });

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
    return reply("generation_unavailable", 503);
  }
}
