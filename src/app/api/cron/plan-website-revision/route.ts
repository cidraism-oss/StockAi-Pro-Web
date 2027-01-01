import { randomUUID } from "node:crypto";

import {
  FieldValue
} from "firebase-admin/firestore";

import { database } from "@/lib/store";

import {
  revisionProvider,
  planWebsiteRevision
} from "@/lib/websiteRevisionPlan";

import {
  revisionInput,
  validRules,
  readRevisionInput
} from "@/lib/revisionInput";

import { hash } from "@/lib/previewAccess.mjs";
import { inspect } from "@/lib/buildGuard";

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

    const queue = db
      .collection("coreWebsiteRevisions")
      .where("mode", "==", mode);

    const token = randomUUID();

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
              .where("status", "==", "planning")
              .where("leaseUntil", "<=", now)
              .orderBy("leaseUntil")
              .limit(1)
          )
        ).docs[0] ?? (
          await tx.get(
            queue
              .where("status", "==", "verified")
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

        const data = row.data();

        if (data.status === "planning") {
          return hold(
            "planning_outcome_unknown"
          );
        }

        const {
          owner,
          project,
          job,
          sourceReceipt,
          notesHash
        } = data;

        const attempts = data.planAttempts ?? 0;

        if (
          data.mode !== mode ||
          !/^[a-f0-9]{64}$/.test(row.id) ||
          !Number.isSafeInteger(attempts) ||
          attempts < 0 ||
          attempts >= 3
        ) {
          return hold(
            "invalid_planning_request"
          );
        }

        const review = await tx.get(
          db.doc(
            "coreWebsiteReviews/" + row.id
          )
        );

        const input = await revisionInput(
          db,
          tx,
          review,
          row
        );

        if (!input || !input.allowed) {
          return hold(
            "review_or_allowance_changed"
          );
        }

        const {
          notes,
          account
        } = input;

        const rules =
          guard.get("rules") ?? [];

        if (!validRules(rules)) {
          return hold("invalid_rules");
        }

        const check = inspect(notes, rules);

        if (check.action !== "allow") {
          tx.create(
            db.collection("coreGuardEvents").doc(),
            {
              ...check,
              uid: owner,
              stage: "revision_planning",
              reviewId: row.id,
              at: now,
              version: guard.get("version") ?? 0
            }
          );

          return hold("policy");
        }

        const leaseUntil = now + 120000;

        tx.update(ref, {
          status: "planning",
          token,
          leaseUntil,
          updated: now,
          planAttempts: attempts + 1,
          reason: null
        });

        return {
          state: "planning",
          ref,
          owner,
          project,
          job,
          sourceReceipt,
          notesHash,
          notes,
          rules,
          attempts: attempts + 1,
          leaseUntil,

          snapshots: [
            review,
            account,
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
      owner,
      project,
      job,
      sourceReceipt,
      notesHash
    } = claim;

    let result:
      | Awaited<
          ReturnType<typeof planWebsiteRevision>
        >
      | undefined;

    let failure = "source_read_failed";

    try {
      const files = await readRevisionInput(
        db,
        job,
        { owner, project, mode },
        sourceReceipt
      );

      if (claim.leaseUntil - Date.now() < 60000) {
        throw Error("Insufficient time");
      }

      failure = "planning_outcome_unknown";

      result = await planWebsiteRevision(
        {
          files,
          sourceReceipt,
          notesHash,
          notes: claim.notes,
          rules: claim.rules
        },

        revisionProvider(
          db,
          ref,
          token,
          claim.leaseUntil,
          claim.snapshots,
          "plan"
        )
      );
    } catch {
      // Uncertain provider outcomes require review.
    }

    const plan = result;

    const state = await db.runTransaction(
      async tx => {
        const receipt = ref
          .collection("planningRuns")
          .doc(token);

        const [row, prior] = await tx.getAll(
          ref,
          receipt
        );

        if (prior.exists) {
          return "recorded";
        }

        const current = await tx.getAll(
          ...claim.snapshots.map(s => s.ref)
        );

        const input = await revisionInput(
          db,
          tx,
          current[0],
          row
        );

        const now = Date.now();

        const owns =
          row.get("status") === "planning" &&
          row.get("token") === token;

        const valid =
          owns &&
          row.get("leaseUntil") === claim.leaseUntil &&
          claim.leaseUntil > now &&
          row.get("notesHash") === notesHash &&
          row.get("sourceReceipt") === sourceReceipt &&
          row.get("owner") === owner &&
          row.get("project") === project &&
          row.get("job") === job &&
          row.get("mode") === mode &&
          input?.allowed === true &&

          current.every((s, i) => {
            const before =
              claim.snapshots[i].updateTime;

            return before
              ? s.updateTime?.isEqual(before)
              : !s.exists;
          });

        const usage = plan?.usage ?? null;

        tx.create(receipt, {
          owner,
          project,
          job,
          mode,
          sourceReceipt,
          notesHash,

          changesHash:
            plan?.state === "planned"
              ? hash(
                  JSON.stringify(
                    plan.changes.map(c => [
                      c.path,
                      c.digest,
                      c.instruction
                    ])
                  )
                )
              : null,

          usage,
          outcome: plan?.state ?? failure,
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

        const finish = (
          status: string,
          reason: string,
          delay = 0
        ) => {
          tx.update(ref, {
            status,
            reason,
            updated: now + delay,
            token: null,
            leaseUntil: null,
            planningRun: token,

            changes:
              valid && plan?.state === "planned"
                ? plan.changes
                : []
          });

          return status;
        };

        if (!valid) {
          return finish(
            "held",
            "planning_context_changed"
          );
        }

        if (!plan) {
          return finish("held", failure);
        }

        if (plan.state === "rate_limited") {
          return claim.attempts >= 3
            ? finish(
                "held",
                "provider_rate_limit"
              )
            : finish(
                "verified",
                "provider_rate_limit",
                60000 * claim.attempts
              );
        }

        return finish(
          plan.state,
          plan.reason
        );
      }
    );

    return reply(state);
  } catch {
    return reply(
      "planning_unavailable",
      503
    );
  }
}
