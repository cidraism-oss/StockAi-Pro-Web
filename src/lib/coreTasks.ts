import "server-only";

import {
  randomUUID
} from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  delay,
  expired,
  monitor
} from "./coreRecovery";

import {
  buildScope,
  enabled
} from "./engineQueue";

import {
  runCoreAI
} from "./coreAI";

import {
  classify,
  type Quote
} from "./quotes";

import {
  environment
} from "./projectFinance";

import {
  remember
} from "./developmentMemory";

import {
  checkPreviewWorker,
  isPreviewJob
} from "./previewWorkerAccess";

/* ==========================================
   STOCKAI-PRO CORE DEVELOPMENT TASKS
   ========================================== */

type Build = NonNullable<
  Awaited<ReturnType<typeof buildScope>>
>;

type Advice = Awaited<
  ReturnType<typeof runCoreAI>
>;

type Step =
  | "design"
  | "generate"
  | "finance"
  | "assistant"
  | "voice"
  | "isolation"
  | "tests"
  | "packageDemo";

type Stage =
  | "plan"
  | Step;

type Result =
  | {
      ok: true;
      receipt: string;
    }
  | {
      ok: false;
      reason: string;
      retryable: boolean;
      safeToRepeat?: boolean;
    };

type Work = {
  signal: AbortSignal;

  operation: string;

  build: Build;

  advice: Advice;

  receipts: Partial<
    Record<Stage, string>
  >;
};

export type Handlers = Partial<
  Record<
    Step,
    (work: Work) => Promise<Result>
  >
>;

/* ==========================================
   DEVELOPMENT WORKFLOW STAGES
   ========================================== */

function stages(
  finance: boolean
): Stage[] {
  const list: Stage[] = [
    "plan",
    "design",
    "generate"
  ];

  if (finance) {
    list.push("finance");
  }

  return [
    ...list,
    "assistant",
    "voice",
    "isolation",
    "tests",
    "packageDemo"
  ];
}

/* ==========================================
   RUN NEXT AUTHORISED DEVELOPMENT TASK
   ========================================== */

export async function runNextTask(
  db: Firestore,

  id: string,

  token: string,

  handlers: Handlers
) {
  const build = await buildScope(
    db,
    id,
    token
  );

  if (!build?.scope) {
    throw Error(
      "Linked demo required"
    );
  }

  const {
    engine
  } = build;

  const {
    owner,
    project,
    mode,
    brief
  } = build.scope;

  const ref = db
    .collection("coreBuildJobs")
    .doc(id);

  const plan = ref
    .collection("tasks")
    .doc("plan");

  const order = stages(
    Boolean(build.finance)
  );

  const lease = randomUUID();

  /* ========================================
     TRANSACTIONAL TASK MANAGEMENT
     ======================================== */

  async function transition(
    end?: {
      stage: Stage;
      result: Result;
      advice?: Advice;
    }
  ) {
    return db.runTransaction(
      async tx => {
        const [
          job,
          flags,
          quote,
          purchase,
          link,
          saved
        ] = await tx.getAll(
          ref,

          db.doc(
            "settings/coreEngines"
          ),

          db.collection(
            "coreQuotes"
          ).doc(id),

          db.collection(
            "appBuilderPurchases"
          ).doc(project),

          db.collection(
            "coreDemoRequests"
          ).doc(id),

          plan
        );

        const q =
          quote.data() as Quote | undefined;

        const s =
          job.get("scope");

        /* ==================================
           VERIFY WORKER AND PROJECT
           ================================== */

        if (
          job.get("status") !== "running" ||

          job.get("token") !== token ||

          job.get("engine") !== engine ||

          !enabled(
            flags.data() ?? {},
            engine
          ) ||

          s?.quoteId !== id ||

          s.delivery !== "demo" ||

          s.owner !== owner ||

          s.project !== project ||

          s.mode !== mode ||

          s.brief !== brief ||

          s.assistant !== true ||

          s.voice !== true ||

          link.get("owner") !== owner ||

          link.get("project") !== project ||

          link.get("mode") !== mode ||

          link.get("brief") !== brief ||

          !q ||

          q.customer !== owner ||

          q.engine !== engine
        ) {
          throw Error(
            "Worker or project changed"
          );
        }

        /* ==================================
           VERIFY PREVIEW OR PURCHASE ACCESS
           ================================== */

        if (isPreviewJob(job)) {
          await checkPreviewWorker(
            db,
            tx,
            job
          );

        } else if (
          purchase.get("ownerUid") !== owner ||

          environment(
            purchase.get("mode"),

            purchase.get("status")
          ) !== mode
        ) {
          throw Error(
            "Purchase ownership changed"
          );
        }

        /* ==================================
           VERIFY COMMERCIAL APPROVAL
           ================================== */

        const automatic =
          q.status === "automatic" &&

          classify(
            q,
            q.threshold
          ) === "automatic";

        const approved =
          q.status === "approved" &&

          process.env.STOCKAI_OWNER_UID &&

          q.decision?.actor ===
            process.env.STOCKAI_OWNER_UID;

        if (
          !automatic &&
          !approved
        ) {
          throw Error(
            "Approval required"
          );
        }

        /* ==================================
           IDENTIFY CURRENT DEVELOPMENT STAGE
           ================================== */

        const index =
          job.get("workflow.index") ?? 0;

        const stage =
          order[index];

        if (
          !Number.isInteger(index) ||

          !stage ||

          (
            job.get("workflow") &&

            job.get(
              "workflow.version"
            ) !== 1
          )
        ) {
          throw Error(
            "Invalid workflow"
          );
        }

        const task = ref
          .collection("tasks")
          .doc(stage);

        const previous =
          await tx.get(task);

        const receipts =
          job.get(
            "workflow.receipts"
          ) ?? {};

        /* VERIFY PREVIOUS STAGE RECEIPTS */

        if (
          order
            .slice(0, index)
            .some(
              k => !receipts[k]
            ) ||

          receipts[stage]
        ) {
          throw Error(
            "Check dependencies"
          );
        }

        const now = Date.now();

        const operation =
          id + ":" + stage;

        const advice =
          saved.get(
            "advice"
          ) as Advice | undefined;

        /* ==================================
           CLAIM NEXT DEVELOPMENT TASK
           ================================== */

        if (!end) {
          if (
            job.get("active") ||

            job.get("retryAt") ||

            (
              previous.get(
                "attempts"
              ) ?? 0
            ) >= 3
          ) {
            throw Error(
              "Task unavailable"
            );
          }

          if (
            previous.exists &&

            !(
              previous.get(
                "status"
              ) === "failed" &&

              previous.get(
                "retryable"
              ) === true
            )
          ) {
            throw Error(
              "Task already claimed"
            );
          }

          if (
            stage !== "plan" &&
            !advice
          ) {
            throw Error(
              "Missing plan"
            );
          }

          if (
            stage !== "plan" &&

            typeof handlers[stage] !==
              "function"
          ) {
            return {
              state: "missing-handler",

              stage
            } as const;
          }

          /* REGISTER TASK LEASE */

          tx.set(
            task,

            {
              operation,

              lease,

              started: now,

              status: "running",

              attempts:
                (
                  previous.get(
                    "attempts"
                  ) ?? 0
                ) + 1
            }
          );

          /* UPDATE DEVELOPMENT PROGRESS */

          tx.update(
            ref,

            {
              active: {
                stage,

                lease,

                deadline:
                  now + 900000
              },

              workflow: {
                version: 1,

                index,

                receipts
              },

              stage,

              updated: now,

              progress: Math.floor(
                index * 100 /
                order.length
              )
            }
          );

          return {
            state: "claimed",

            stage,

            operation,

            receipts,

            advice
          } as const;
        }

        /* ==================================
           VERIFY EXISTING TASK LEASE
           ================================== */

        if (
          job.get("active.lease") !== lease ||

          expired(
            job.get("updated"),

            job.get(
              "active.deadline"
            )
          )
        ) {
          throw Error(
            "Expired task"
          );
        }

        if (
          end.stage !== stage ||

          previous.get("lease") !== lease ||

          previous.get("status") !==
            "running"
        ) {
          throw Error(
            "Stale result"
          );
        }

        /* ==================================
           PROCESS COMPLETED TASK
           ================================== */

        const result = end.result;

        const next =
          index +
          (result.ok ? 1 : 0);

        const status =
          !result.ok
            ? "failed"
            : next === order.length
              ? "completed"
              : "running";

        const progress = Math.floor(
          next * 100 /
          order.length
        );

        /* AUTOMATIC RETRY MANAGEMENT */

        const wait =
          !result.ok &&

          result.retryable === true &&

          result.safeToRepeat === true

            ? delay(
                previous.get(
                  "attempts"
                )
              )

            : 0;

        const retryable =
          wait > 0;

        const label =
          !result.ok

            ? (
                retryable
                  ? "Retry scheduled: "
                  : "Review required: "
              ) + stage

            : status === "completed"
              ? "Demo packaged"
              : "Next: " + order[next];

        const summary = {
          status,

          progress,

          stage: label,

          updated: now,

          retryable: false
        };

        const updatedReceipts =
          result.ok
            ? {
                ...receipts,

                [stage]:
                  result.receipt
              }
            : receipts;

        /* ==================================
           PRESERVE CORE DEVELOPMENT MEMORY
           ================================== */

        await remember(
          db,

          tx,

          id,

          {
            owner,

            project,

            mode
          },

          {
            stage,

            attempt:
              previous.get("attempts"),

            at: now,

            ok: result.ok,

            receipts:
              updatedReceipts
          }
        );

        /* ==================================
           SAVE DEVELOPMENT TASK RESULT
           ================================== */

        tx.update(
          task,

          {
            status:
              result.ok
                ? "completed"
                : "failed",

            finished: now,

            retryable,

            lease: null,

            ...(
              result.ok
                ? {
                    receipt:
                      result.receipt
                  }
                : {
                    reason:
                      result.reason
                  }
            ),

            ...(
              end.advice
                ? {
                    advice:
                      end.advice
                  }
                : {}
            )
          }
        );

        /* ==================================
           UPDATE CENTRAL DEVELOPMENT JOB
           ================================== */

        tx.update(
          ref,

          {
            ...summary,

            active: null,

            interruptions: 0,

            retryAt:
              wait
                ? now + wait
                : null,

            retryStage:
              wait
                ? stage
                : null,

            token:
              status === "running"
                ? token
                : null,

            workflow: {
              version: 1,

              index: next,

              receipts:
                updatedReceipts
            }
          }
        );

        /* RECORD COMPLETED WORKER ATTEMPT */

        if (status !== "running") {
          tx.create(
            ref
              .collection("attempts")
              .doc(token),

            {
              ...summary,

              reason:
                result.ok
                  ? null
                  : result.reason,

              tokens:
                job.get("tokens"),

              costCents:
                job.get("costCents")
            }
          );
        }

        return {
          state: status,

          stage,

          progress
        } as const;
      }
    );
  }

  /* ========================================
     START DEVELOPMENT TASK
     ======================================== */

  const start =
    await transition();

  if (start.state !== "claimed") {
    return start;
  }

  const {
    stage,

    operation,

    receipts
  } = start;

  let advice:
    Advice | undefined;

  let result: Result = {
    ok: false,

    reason: "Interrupted",

    retryable: false
  };

  /* ========================================
     MONITOR ACTIVE DEVELOPMENT WORKER
     ======================================== */

  await monitor(
    db,

    id,

    token,

    lease,

    async signal => {
      try {
        /* CORE AI DEVELOPMENT PLANNING */

        if (stage === "plan") {
          advice = await runCoreAI(
            db,

            id,

            token,

            "plan",

            "demo-plan-v1"
          );

          result =
            advice.questions.length ||

            !advice.steps.length

              ? {
                  ok: false,

                  reason:
                    "Plan requires clarification",

                  retryable: false
                }

              : {
                  ok: true,

                  receipt:
                    "demo-plan-v1"
                };

        } else {
          /* RUN REGISTERED DEVELOPMENT HANDLER */

          result = await handlers[stage]!({
            signal,

            operation,

            build,

            receipts,

            advice:
              start.advice!
          });
        }

        /* VALIDATE WORKER RESPONSE */

        const value =
          result.ok
            ? result.receipt
            : result.reason;

        if (
          typeof result.ok !== "boolean" ||

          typeof value !== "string" ||

          !value.trim() ||

          value.length > 500
        ) {
          throw Error(
            "Invalid result"
          );
        }

      } catch {
        result = {
          ok: false,

          reason:
            "Inspect operation before retry",

          retryable: false
        };
      }
    }
  );

  /* COMPLETE AUTHORISED TASK TRANSITION */

  return transition({
    stage,

    result,

    advice
  });
}
