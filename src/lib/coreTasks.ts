import "server-only";

import { randomUUID } from "node:crypto";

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
   STOCKAI-CORE DEVELOPMENT TASKS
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
   RUN NEXT AUTHORISED DEVELOPMENT TASK
   ========================================== */

export async function runNextTask(
  db: Firestore,
  id: string,
  token: string,
  handlers: Handlers
) {
  const build =
    await buildScope(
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

  /* DEVELOPMENT STAGE ORDER */

  const order: Stage[] = [
    "plan",
    "design",
    "generate"
  ];

  if (build.finance) {
    order.push("finance");
  }

  order.push(
    "assistant",
    "voice",
    "isolation",
    "tests",
    "packageDemo"
  );

  const lease = randomUUID();

  /* ========================================
     TRANSACTIONAL TASK TRANSITION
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

        /* VERIFY WORKER AND PROJECT */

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

        /* VERIFY PREVIEW OR PURCHASE */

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

        /* COMMERCIAL APPROVAL */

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

        if (!automatic && !approved) {
          throw Error(
            "Approval required"
          );
        }

        /* IDENTIFY CURRENT STAGE */

        const index =
          job.get("workflow.index") ?? 0;

        const stage =
          order[index];

        if (
          !Number.isInteger(index) ||
          !stage ||

          (
            job.get("workflow") &&

            job.get("workflow.version") !== 1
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
          job.get("workflow.receipts") ?? {};

        /* VERIFY PREVIOUS DEVELOPMENT STAGES */

        if (
          order
            .slice(0, index)
            .some(k => !receipts[k]) ||

          receipts[stage]
        ) {
          throw Error(
            "Check dependencies"
          );
        }

        const now =
          Date.now();

        const operation =
          id + ":" + stage;

        const advice =
          saved.get("advice") as Advice | undefined;

        const attempts =
          previous.get("attempts") ?? 0;

        if (
          !Number.isSafeInteger(attempts) ||
          attempts < 0
        ) {
          throw Error(
            "Invalid attempts"
          );
        }

        /* CLAIM NEXT DEVELOPMENT TASK */

        if (!end) {
          if (
            job.get("active") ||
            job.get("retryAt") ||
            attempts >= 3
          ) {
            throw Error(
              "Task unavailable"
            );
          }

          if (
            previous.exists &&

            !(
              previous.get("status") ===
                "failed" &&

              previous.get("retryable") === true
            )
          ) {
            throw Error(
              "Task already claimed"
            );
          }

          if (
            stage !== "plan" &&

            (
              !advice ||

              saved.get("status") !==
                "completed" ||

              saved.get("receipt") !==
                receipts.plan
            )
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

          tx.set(task, {
            operation,
            lease,

            started: now,
            status: "running",

            attempts: attempts + 1
          });

          tx.update(ref, {
            active: {
              stage,
              lease,
              deadline: now + 900000
            },

            workflow: {
              version: 1,
              index,
              receipts
            },

            stage,
            updated: now,

            progress: Math.floor(
              index * 100 / order.length
            )
          });

          return {
            state: "claimed",
            stage,
            operation,
            receipts,
            advice
          } as const;
        }

        /* VERIFY LEASE BEFORE COMPLETION */

        if (
          job.get("active.lease") !== lease ||

          job.get("active.stage") !== stage ||

          expired(
            job.get("updated"),
            job.get("active.deadline")
          )
        ) {
          throw Error(
            "Expired task"
          );
        }

        if (
          end.stage !== stage ||

          previous.get("lease") !== lease ||

          previous.get("operation") !==
            operation ||

          previous.get("status") !==
            "running"
        ) {
          throw Error(
            "Stale result"
          );
        }

        /* PROCESS TASK RESULT */

        const result =
          end.result;

        const next =
          index + (result.ok ? 1 : 0);

        const status =
          !result.ok
            ? "failed"
            : next === order.length
              ? "completed"
              : "running";

        const progress =
          Math.floor(
            next * 100 / order.length
          );

        /* CONTROLLED AUTOMATIC RETRIES */

        const wait =
          !result.ok &&

          result.retryable === true &&

          result.safeToRepeat === true

            ? delay(attempts)
            : 0;

        const label =
          !result.ok

            ? (
                wait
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

        /* PRESERVE DEVELOPMENT MEMORY */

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
            attempt: attempts,
            at: now,
            ok: result.ok,
            receipts: updatedReceipts
          }
        );

        /* SAVE COMPLETED DEVELOPMENT TASK */

        tx.update(task, {
          status:
            result.ok
              ? "completed"
              : "failed",

          finished: now,

          retryable: wait > 0,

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
        });

        /* UPDATE CENTRAL DEVELOPMENT JOB */

        tx.update(ref, {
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
            receipts: updatedReceipts
          }
        });

        /* RECORD FINAL WORKER ATTEMPT */

        if (status !== "running") {
          tx.create(
            ref.collection(
              "attempts"
            ).doc(token),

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
     START AUTHORISED DEVELOPMENT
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
    | Advice
    | undefined;

  /* ========================================
     EXECUTE MONITORED DEVELOPMENT TASK
     ======================================== */

  const result =
    await monitor<Result>(
      db,
      id,
      token,
      lease,

      async signal => {
        try {
          signal.throwIfAborted();

          let output: Result;

          if (stage === "plan") {
            advice = await runCoreAI(
              db,
              id,
              token,

              "plan",
              "demo-plan-v1",
              "",
              signal
            );

            output =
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
            output =
              await handlers[stage]!({
                signal,
                operation,
                build,
                receipts,

                advice:
                  start.advice!
              });
          }

          signal.throwIfAborted();

          const value =
            output.ok
              ? output.receipt
              : output.reason;

          if (
            typeof output.ok !== "boolean" ||

            typeof value !== "string" ||

            !value.trim() ||

            value.length > 500
          ) {
            throw Error(
              "Invalid result"
            );
          }

          return output;
        } catch {
          return {
            ok: false,

            reason:
              "Inspect operation before retry",

            retryable: false
          };
        }
      }
    );

  /* COMPLETE DEVELOPMENT TRANSITION */

  return transition({
    stage,
    result,
    advice
  });
}
