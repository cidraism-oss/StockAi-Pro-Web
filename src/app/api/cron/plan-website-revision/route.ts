import {
  randomUUID
} from "node:crypto";

import {
  FieldValue
} from "firebase-admin/firestore";

import {
  database
} from "@/lib/store";

import {
  routes
} from "@/lib/aiProviders";

import {
  validId
} from "@/lib/engineQueue";

import {
  safeId
} from "@/lib/projectFinance";

import {
  access,
  hash
} from "@/lib/previewAccess.mjs";

import {
  readDemoPackage
} from "@/lib/packageWorker";

import {
  planWebsiteRevision
} from "@/lib/websiteRevisionPlan";

export const dynamic = "force-dynamic";

export const runtime = "nodejs";

export const maxDuration = 90;

function reply(
  state: string,
  status = 200
) {
  return Response.json(
    {
      state
    },
    {
      status,

      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}

/* ==========================================
   AUTOMATED AI REVISION PLANNING WORKER
   ========================================== */

export async function GET(
  req: Request
) {
  const secret =
    process.env.CRON_SECRET;

  if (
    !secret ||

    req.headers.get("authorization") !==
      "Bearer " + secret
  ) {
    return reply(
      "unauthorized",
      401
    );
  }

  /* VERIFY OPERATING ENVIRONMENT */

  const mode = new URL(
    req.url
  ).searchParams.get(
    "mode"
  );

  if (
    mode !== "test" &&
    mode !== "live"
  ) {
    return reply(
      "invalid_mode",
      400
    );
  }

  try {
    const db = database();

    const queue = db
      .collection(
        "coreWebsiteRevisions"
      )
      .where(
        "mode",
        "==",
        mode
      );

    const token = randomUUID();

    /* ========================================
       CLAIM THE NEXT VERIFIED REVISION
       ======================================== */

    const claim = await db.runTransaction(
      async tx => {
        const [
          flags,
          platform,
          guard
        ] = await tx.getAll(
          db.doc(
            "settings/coreEngines"
          ),

          db.doc(
            "settings/platform"
          ),

          db.doc(
            "settings/buildGuard"
          )
        );

        /* PLATFORM OPERATIONAL CONTROLS */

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

        /* CHECK INTERRUPTED PLANNING REQUESTS */

        const row = (
          await tx.get(
            queue
              .where(
                "status",
                "==",
                "planning"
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
          )
        ).docs[0]

        ?? (
          await tx.get(
            queue
              .where(
                "status",
                "==",
                "verified"
              )
              .where(
                "updated",
                "<=",
                now
              )
              .orderBy(
                "updated"
              )
              .limit(1)
          )
        ).docs[0];

        if (!row) {
          return {
            state: "idle"
          };
        }

        const ref = row.ref;

        /* ====================================
           SAFE PROCESSING HOLD
           ==================================== */

        function hold(
          reason: string
        ) {
          tx.update(
            ref,
            {
              status: "held",

              reason,

              token: null,

              leaseUntil: null,

              updated: now
            }
          );

          return {
            state: "held"
          };
        }

        const data = row.data();

        /*
         * An interrupted AI request may already
         * have incurred provider costs.
         * Hold it for reconciliation.
         */

        if (
          data.status === "planning"
        ) {
          return hold(
            "planning_outcome_unknown"
          );
        }

        const {
          owner,
          project,
          job,
          sourceReceipt,
          notesHash,
          round
        } = data;

        const attempts =
          data.planAttempts ?? 0;

        /* ====================================
           VALIDATE REVISION IDENTITY
           ==================================== */

        if (
          !validId(job) ||

          !safeId(owner) ||

          !safeId(project) ||

          data.reviewId !== row.id ||

          data.mode !== mode ||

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

          !Number.isSafeInteger(attempts) ||

          attempts < 0 ||

          attempts >= 3
        ) {
          return hold(
            "invalid_planning_request"
          );
        }

        /* ====================================
           RETRIEVE CUSTOMER REVIEW
           ==================================== */

        const reviewRef = db.doc(
          "coreWebsiteReviews/" +
          row.id
        );

        const purchaseRef = db.doc(
          "appBuilderPurchases/" +
          project
        );

        const [
          review,
          purchase
        ] = await tx.getAll(
          reviewRef,
          purchaseRef
        );

        const notes =
          review.get("notes");

        /* VERIFY THE ORIGINAL INSTRUCTIONS */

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

          hash(notes) !== notesHash
        ) {
          return hold(
            "review_changed"
          );
        }

        /* ====================================
           VERIFY SOURCE WEBSITE OWNERSHIP
           ==================================== */

        const preview = await access(
          db,
          tx,
          job,
          owner
        );

        if (
          !preview ||

          preview.receipt !== sourceReceipt ||

          preview.mode !== mode ||

          preview.project !== project
        ) {
          return hold(
            "source_changed"
          );
        }

        /* ====================================
           CONFIRM REVISION ALLOWANCE
           ==================================== */

        const used =
          purchase.get(
            "revisionsUsed"
          ) ?? 0;

        const limit =
          purchase.get(
            "revisionLimit"
          ) ?? 4;

        if (
          !Number.isSafeInteger(used) ||

          used < 0 ||

          used + 1 !== round ||

          !Number.isSafeInteger(limit) ||

          limit > 4 ||

          used >= limit
        ) {
          return hold(
            "allowance_changed"
          );
        }

        /* ====================================
           VALIDATE CURRENT BUILD RESTRICTIONS
           ==================================== */

        const rules =
          guard.get("rules") ?? [];

        if (
          !Array.isArray(rules) ||

          rules.some(
            r =>
              typeof r?.phrase !== "string" ||

              !r.phrase.trim() ||

              ![
                "block",
                "review"
              ].includes(r.action)
          )
        ) {
          return hold(
            "invalid_rules"
          );
        }

        /* SELECT CONFIGURED AI PROVIDER */

        const route =
          routes("plan")[0];

        const leaseUntil =
          now + 120000;

        /* CLAIM EXCLUSIVE PROCESSING RIGHTS */

        tx.update(
          ref,
          {
            status: "planning",

            token,

            leaseUntil,

            updated: now,

            planAttempts:
              attempts + 1,

            reason: null
          }
        );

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

          route,

          attempts:
            attempts + 1,

          leaseUntil,

          snapshots: [
            review,
            purchase,
            guard,
            flags,
            platform
          ]
        };
      }
    );

    if (!claim.ref) {
      return reply(
        claim.state
      );
    }

    /* ========================================
       RETRIEVE ORIGINAL VERIFIED SOURCE
       ======================================== */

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
          ReturnType<
            typeof planWebsiteRevision
          >
        >
      | undefined;

    let failure =
      "source_read_failed";

    try {
      const files =
        await readDemoPackage(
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
        claim.leaseUntil -
          Date.now() < 60000
      ) {
        throw Error(
          "Insufficient time"
        );
      }

      /* ======================================
         EXECUTE AI REVISION PLANNING
         ====================================== */

      failure =
        "planning_outcome_unknown";

      result =
        await planWebsiteRevision(
          {
            files,

            sourceReceipt,

            notesHash,

            notes: claim.notes,

            rules: claim.rules
          },

          claim.route
        );
    } catch {
      /*
       * Never automatically repeat a
       * potentially billable request.
       */
    }

    const plan = result;

    /* ========================================
       SAVE AI PLAN AND USAGE TRANSACTIONALLY
       ======================================== */

    const state =
      await db.runTransaction(
        async tx => {
          const receipt = ref
            .collection(
              "planningRuns"
            )
            .doc(token);

          const [
            row,
            prior
          ] = await tx.getAll(
            ref,
            receipt
          );

          /* PREVENT DUPLICATE COST RECORDING */

          if (prior.exists) {
            return "recorded";
          }

          const current =
            await tx.getAll(
              ...claim.snapshots.map(
                s => s.ref
              )
            );

          const preview = await access(
            db,
            tx,
            job,
            owner
          );

          const now = Date.now();

          /* VERIFY PROCESSING OWNERSHIP */

          const owns =
            row.get("status") ===
              "planning" &&

            row.get("token") === token;

          /* ==================================
             RECHECK ALL SOURCE AND PERMISSION
             CONDITIONS BEFORE ACCEPTING PLAN
             ================================== */

          const valid =
            owns &&

            row.get("leaseUntil") ===
              claim.leaseUntil &&

            claim.leaseUntil > now &&

            row.get("notesHash") ===
              notesHash &&

            row.get("sourceReceipt") ===
              sourceReceipt &&

            row.get("owner") === owner &&

            row.get("project") === project &&

            row.get("job") === job &&

            row.get("mode") === mode &&

            preview?.receipt ===
              sourceReceipt &&

            preview.mode === mode &&

            preview.project === project &&

            current.every(
              (s, i) => {
                const before =
                  claim.snapshots[i]
                    .updateTime;

                return before

                  ? s.updateTime?.isEqual(
                      before
                    )

                  : !s.exists;
              }
            );

          const usage =
            plan?.usage ?? null;

          /* ==================================
             CREATE PERMANENT PROCESSING RECORD
             ================================== */

          tx.create(
            receipt,
            {
              owner,

              project,

              job,

              mode,

              sourceReceipt,

              notesHash,

              usage,

              outcome:
                plan?.state ?? failure,

              valid,

              created: now
            }
          );

          /* ==================================
             RECORD AI TOKEN AND PROVIDER COSTS
             ================================== */

          if (usage) {
            const counters = {
              tokens:
                FieldValue.increment(
                  usage.incoming +
                  usage.outgoing
                ),

              costCents:
                FieldValue.increment(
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
                "coreBuildJobs/" +
                job
              ),

              counters
            );

            tx.set(
              db.doc(
                "coreProjectUsage/" +
                key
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

          /* DO NOT OVERWRITE A NEWER WORKER */

          if (!owns) {
            return "lost";
          }

          /* ==================================
             COMPLETE PLANNING WORKFLOW
             ================================== */

          const finish = (
            status: string,

            reason: string,

            delay = 0
          ) => {
            tx.update(
              ref,
              {
                status,

                reason,

                updated:
                  now + delay,

                token: null,

                leaseUntil: null,

                planningRun: token,

                changes:
                  valid &&
                  plan?.state === "planned"

                    ? plan.changes

                    : []
              }
            );

            return status;
          };

          /* SOURCE OR PERMISSIONS CHANGED */

          if (!valid) {
            return finish(
              "held",

              "planning_context_changed"
            );
          }

          /* PROVIDER OR SOURCE FAILURE */

          if (!plan) {
            return finish(
              "held",

              failure
            );
          }

          /* ==================================
             CONTROLLED RATE LIMIT RECOVERY
             ================================== */

          if (
            plan.state === "rate_limited"
          ) {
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

          /* FINAL VALIDATED PLAN */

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
