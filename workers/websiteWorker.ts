import "server-only";

import {
  randomUUID
} from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  templatesReady
} from "../src/lib/componentLibrary";

import {
  enabled,
  validId
} from "../src/lib/engineQueue";

import {
  runNextTask,
  type Handlers
} from "../src/lib/coreTasks";

import {
  runWebsiteStep
} from "../src/lib/generationWorker";

import {
  AccessDenied
} from "../src/lib/productionAccess";

import {
  checkPreviewWorker,
  isPreviewJob
} from "../src/lib/previewWorkerAccess";

import {
  isolatedHandlers
} from "./isolatedChecks";

/* ==========================================
   STOCKAI-PRO
   DEDICATED WEBSITE DEVELOPMENT WORKER
   ========================================== */

type Extensions = Required<
  Pick<
    Handlers,

    | "assistant"
    | "voice"
    | "packageDemo"
  >
> & Pick<
  Handlers,
  "finance"
>;

/*
  Registration must remain side-effect free.

  Firestore may retry the transaction.
*/

export type Register = (
  db: Firestore,

  id: string,

  token: string
) => Extensions;

/* ==========================================
   RUN AUTHORISED WEBSITE DEVELOPMENT JOB
   ========================================== */

export async function runWebsiteJob(
  db: Firestore,

  mode: "test" | "live",

  image: string,

  register: Register
) {
  /* VERIFY WORKER CONFIGURATION */

  if (
    (
      mode !== "test" &&
      mode !== "live"
    ) ||

    !/^[a-f0-9]{64}$/.test(image) ||

    typeof register !== "function"
  ) {
    throw Error(
      "Invalid website worker configuration"
    );
  }

  /* ========================================
     RETRIEVE NEXT WEBSITE DEVELOPMENT JOB
     ======================================== */

  const queue = db
    .collection("coreBuildJobs")

    .where(
      "engine",
      "==",
      "website"
    )

    .where(
      "scope.delivery",
      "==",
      "demo"
    )

    .where(
      "scope.mode",
      "==",
      mode
    )

    .where(
      "status",
      "==",
      "queued"
    )

    .orderBy(
      "updated",
      "asc"
    )

    .limit(1);

  /* ========================================
     ATOMIC WORKER CLAIM
     ======================================== */

  const claim = await db.runTransaction(
    async tx => {
      const flags = await tx.get(
        db.doc(
          "settings/coreEngines"
        )
      );

      /* VERIFY CORE AND WEBSITE ENGINE */

      if (
        !enabled(
          flags.data() ?? {},
          "website"
        )
      ) {
        return {
          state: "disabled"
        } as const;
      }

      const [job] = (
        await tx.get(queue)
      ).docs;

      if (!job) {
        return {
          state: "idle"
        } as const;
      }

      const id = job.id;

      const attempts =
        job.get("attempts");

      const index =
        job.get("workflow.index") ?? 0;

      const finance =
        Boolean(job.get("finance"));

      /* ====================================
         VERIFY DEVELOPMENT QUEUE INTEGRITY
         ==================================== */

      if (
        !validId(id) ||

        job.get("scope.quoteId") !== id ||

        job.get("scope.assistant") !== true ||

        job.get("scope.voice") !== true ||

        job.get("active") ||

        job.get("token") ||

        job.get("retryAt") ||

        !Number.isSafeInteger(attempts) ||

        attempts < 0 ||

        !Number.isInteger(index) ||

        index < 0 ||

        index >= (
          finance
            ? 9
            : 8
        ) ||

        (
          job.get("workflow") &&

          job.get(
            "workflow.version"
          ) !== 1
        )
      ) {
        tx.update(
          job.ref,

          {
            status: "held",

            stage:
              "Review required: queue data",

            updated:
              Date.now()
          }
        );

        return {
          state: "held",

          id
        } as const;
      }

      /* ====================================
         VERIFY PRE-PAYMENT WEBSITE PERMIT
         ==================================== */

      if (isPreviewJob(job)) {
        try {
          await checkPreviewWorker(
            db,

            tx,

            job
          );

        } catch (e) {
          if (
            !(e instanceof AccessDenied)
          ) {
            throw e;
          }

          /* HOLD EXPIRED OR INVALID PREVIEWS */

          tx.update(
            job.ref,

            {
              status: "held",

              stage:
                "Preview authorisation required",

              updated:
                Date.now(),

              retryable:
                false
            }
          );

          return {
            state: "held",

            id
          } as const;
        }
      }

      /* ====================================
         REGISTER DEVELOPMENT HANDLERS
         ==================================== */

      const token =
        randomUUID();

      const extra = register(
        db,

        id,

        token
      );

      const handlers: Handlers = {
        assistant:
          extra?.assistant,

        voice:
          extra?.voice,

        finance:
          extra?.finance,

        packageDemo:
          extra?.packageDemo,

        ...isolatedHandlers(
          db,

          id,

          token,

          image
        )
      };

      /* VERIFY REQUIRED ENGINE HANDLERS */

      for (
        const key of [
          "assistant",

          "voice",

          "finance",

          "isolation",

          "tests",

          "packageDemo"
        ] as const
      ) {
        if (
          key === "finance" &&
          !finance
        ) {
          continue;
        }

        if (
          typeof handlers[key] !==
          "function"
        ) {
          return {
            state:
              "unconfigured",

            stage:
              key
          } as const;
        }
      }

      /* ====================================
         STOCKAI-SHIELD TEMPLATE VERIFICATION
         ==================================== */

      if (
        index <= 2 &&

        !await templatesReady(
          db,

          tx
        )
      ) {
        return {
          state: "disabled"
        } as const;
      }

      /* ====================================
         ACTIVATE DEVELOPMENT WORKER
         ==================================== */

      tx.update(
        job.ref,

        {
          status: "running",

          token,

          attempts:
            attempts + 1,

          updated:
            Date.now(),

          stage:
            "Starting",

          retryable:
            false,

          workflow:
            job.get("workflow") ?? {
              version: 1,

              index: 0,

              receipts: {}
            }
        }
      );

      return {
        state: "claimed",

        id,

        token,

        handlers,

        index
      } as const;
    }
  );

  /* ========================================
     RETURN UNAVAILABLE WORKER STATUS
     ======================================== */

  if (claim.state !== "claimed") {
    return claim;
  }

  const {
    id,

    token,

    handlers
  } = claim;

  /* ========================================
     EXECUTE WEBSITE DEVELOPMENT WORKFLOW
     ======================================== */

  for (
    let i = claim.index;

    i < 9;

    i++
  ) {
    const result =
      i < 3

        ? await runWebsiteStep(
            db,

            id,

            token
          )

        : await runNextTask(
            db,

            id,

            token,

            handlers
          );

    /* CONTINUE ACTIVE DEVELOPMENT */

    if (
      result.state === "running"
    ) {
      continue;
    }

    /* RETURN FINAL WORKER RESULT */

    if (
      result.state === "failed" ||

      result.state === "completed"
    ) {
      return {
        id,

        state:
          result.state,

        stage:
          result.stage,

        progress:
          result.progress
      };
    }

    throw Error(
      "Unexpected website workflow transition"
    );
  }

  throw Error(
    "Website workflow exceeded stage limit"
  );
}
