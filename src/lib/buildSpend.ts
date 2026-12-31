import "server-only";

import {
  createHash
} from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  routeBuild,

  type BuildSteps
} from "./buildRouter";

import {
  externalBuildRequest,

  routes,

  type AIResult,

  type Task
} from "./aiProviders";

/* ==========================================
   STOCKAI-PRO
   STOCKAI-CORE DEVELOPMENT EXPENDITURE

   Records platform development expenditure.

   Customer AI credit balances are managed
   separately through the credit wallet.
   ========================================== */

/* ==========================================
   DEVELOPMENT REQUEST STRUCTURE
   ========================================== */

type BuildRequest = {
  job: string;

  operation: string;

  task: Task;

  instructions: string;

  input: string;

  schema: object;

  limit: number;

  externalEnabled:
    () => Promise<boolean>;
};

/* ==========================================
   DEVELOPMENT REQUEST IDENTIFICATION
   ========================================== */

const digest = (
  data: unknown
) =>
  createHash("sha256")
    .update(
      JSON.stringify(data)
    )
    .digest("hex");

/* ==========================================
   AUTOMATIC DEVELOPMENT EXECUTION

   Uses the internal development router.

   External AI is accessed only when the
   preceding operating modes cannot complete
   the development task.
   ========================================== */

export async function runBuildTask(
  db: Firestore,

  b: BuildRequest,

  steps: Omit<
    BuildSteps<AIResult>,

    "external"
  >
) {
  /* ========================================
     VALIDATE DEVELOPMENT IDENTITY
     ======================================== */

  if (
    !b.job?.trim() ||

    !b.operation?.trim()
  ) {
    throw Error(
      "Missing build identity"
    );
  }

  /* ========================================
     UNIQUE DEVELOPMENT OPERATION
     ======================================== */

  const id = digest([
    b.job,

    b.operation
  ]);

  /* ========================================
     DEVELOPMENT REQUEST FINGERPRINT
     ======================================== */

  const fingerprint = digest([
    b.task,

    b.instructions,

    b.input,

    b.schema,

    b.limit
  ]);

  /* ========================================
     START AUTOMATIC DEVELOPMENT ROUTING
     ======================================== */

  return routeBuild<AIResult>({
    ...steps,

    /* ======================================
       EXTERNAL AI FALLBACK
       ====================================== */

    external: async () => {
      const stop = (
        reason: string
      ) =>
        ({
          kind: "stop",

          reason
        } as const);

      /* ====================================
         VERIFY EXTERNAL AI ACTIVATION
         ==================================== */

      if (
        await b.externalEnabled() !== true
      ) {
        return stop(
          "external-disabled"
        );
      }

      /* ====================================
         SELECT AVAILABLE AI PROVIDER

         The first available configured
         provider receives priority.
         ==================================== */

      const r =
        routes(
          b.task,

          true
        )[0];

      if (!r) {
        return stop(
          "provider-unavailable"
        );
      }

      /* ====================================
         DEVELOPMENT EXPENDITURE COLLECTION
         ==================================== */

      const ref =
        db.collection(
          "coreBuildSpend"
        ).doc(id);

      /* ====================================
         ATOMIC DEVELOPMENT REQUEST CLAIM

         Prevent simultaneous requests from
         charging the same operation twice.
         ==================================== */

      const claimed =
        await db.runTransaction(
          async tx => {
            const previous =
              await tx.get(ref);

            if (
              previous.exists
            ) {
              return false;
            }

            tx.create(
              ref,

              {
                job:
                  b.job,

                operation:
                  b.operation,

                task:
                  b.task,

                fingerprint,

                provider:
                  r.provider,

                model:
                  r.model,

                inputRate:
                  r.input,

                outputRate:
                  r.output,

                status:
                  "pending",

                started:
                  Date.now()
              }
            );

            return true;
          }
        );

      /* ====================================
         PREVENT DUPLICATE PROVIDER REQUESTS
         ==================================== */

      if (!claimed) {
        return stop(
          "check-existing-operation"
        );
      }

      let result:
        | AIResult
        | null;

      /* ====================================
         AUTHORISE AND PROCESS EXTERNAL AI
         ==================================== */

      try {
        if (
          await steps.authorise() !== true ||

          await b.externalEnabled() !== true
        ) {
          await ref.update({
            status:
              "cancelled",

            finished:
              Date.now()
          });

          return stop(
            "access"
          );
        }

        result =
          await externalBuildRequest(
            r,

            b.instructions,

            b.input,

            b.schema,

            b.limit
          );
      } catch (error) {
        /* ==================================
           UNCERTAIN TRANSACTION

           Preserve the development operation
           for investigation and reconciliation
           before another charge is attempted.
           ================================== */

        await ref.update({
          status:
            "review",

          finished:
            Date.now()
        });

        throw error;
      }

      /* ====================================
         PROVIDER RATE LIMIT HANDLING
         ==================================== */

      if (!result) {
        await ref.update({
          status:
            "rate-limited",

          finished:
            Date.now()
        });

        return stop(
          "rate-limited"
        );
      }

      /* ====================================
         EXTRACT ACTUAL TOKEN USAGE
         ==================================== */

      const {
        incoming,

        outgoing
      } = result;

      /* ====================================
         CALCULATE DEVELOPMENT EXPENDITURE

         Provider pricing is configured in
         ZAR cents per million tokens.
         ==================================== */

      const costCents =
        Math.ceil(
          (
            incoming * r.input +

            outgoing * r.output
          ) / 1000000
        );

      /* ====================================
         RECORD DEVELOPMENT EXPENDITURE

         This is a platform operating cost.

         No customer credit wallet is debited.
         ==================================== */

      await ref.update({
        status:
          "metered",

        incoming,

        outgoing,

        costCents,

        finished:
          Date.now()
      });

      /* ====================================
         RETURN OUTPUT FOR VALIDATION
         ==================================== */

      return {
        kind:
          "candidate",

        value:
          result
      };
    }
  });
}
