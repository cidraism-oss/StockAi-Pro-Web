import "server-only";

import {
  isPreviewJob,
  checkPreviewWorker
} from "./previewWorkerAccess";

import {
  AccessDenied
} from "./productionAccess";

import {
  randomUUID
} from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  environment,
  normalise,
  type Feature
} from "./projectFinance";

import type {
  RequestScope
} from "./coreDispatch";

/* ==========================================
   STOCKAI-PRO CORE ENGINE REGISTRY
   ========================================== */

export const engines = [
  "core",

  "website",

  "apps",

  "software",

  "business"
] as const;

type Engine =
  typeof engines[number];

export type State =
  | "queued"
  | "running"
  | "failed"
  | "completed"
  | "held";

export type Job = {
  engine: Exclude<Engine, "core">;

  status: State;

  progress: number;

  stage: string;

  attempts: number;

  tokens: number;

  costCents: number;

  updated: number;

  retryable: boolean;
};

type Approval = {
  owner: string;

  project: string;

  version: number;

  mode: "live" | "test";

  selected: Feature[];
};

/* ==========================================
   BUILD IDENTIFIER VALIDATION
   ========================================== */

export const validId = (
  id: string
) =>
  typeof id === "string" &&
  /^[A-Za-z0-9-]{1,100}$/.test(id);

/* ==========================================
   ENGINE AVAILABILITY
   ========================================== */

export function enabled(
  flags: Record<string, unknown>,

  key: string
) {
  return (
    flags.core === true &&

    flags[key] === true
  );
}

/* ==========================================
   VERIFY EXISTING DEVELOPMENT QUEUE ENTRY
   ========================================== */

export async function enqueue(
  db: Firestore,

  id: string,

  engine: Job["engine"],

  approval?: Approval
) {
  if (!validId(id)) {
    throw Error(
      "Invalid build"
    );
  }

  const job = await db.collection(
    "coreBuildJobs"
  ).doc(id).get();

  const f =
    job.get("finance");

  if (
    !job.exists ||

    job.get("engine") !== engine ||

    job.get("scope.quoteId") !== id ||

    (
      approval &&

      (
        !f ||

        f.owner !== approval.owner ||

        f.project !== approval.project ||

        f.mode !== approval.mode ||

        f.version !== approval.version ||

        JSON.stringify(
          f.selected
        ) !== JSON.stringify(
          normalise(
            approval.selected
          )
        )
      )
    )
  ) {
    throw Error(
      "Submit the authorised estimate first"
    );
  }
}

/* ==========================================
   CLAIM DEVELOPMENT JOB
   ========================================== */

export async function claim(
  db: Firestore,

  id: string
) {
  if (!validId(id)) {
    throw Error(
      "Invalid build"
    );
  }

  const ref = db.collection(
    "coreBuildJobs"
  ).doc(id);

  return db.runTransaction(
    async tx => {
      const [
        config,

        job
      ] = await tx.getAll(
        db.doc(
          "settings/coreEngines"
        ),

        ref
      );

      const engine =
        job.get("engine");

      if (
        job.get("status") !==
          "queued" ||

        !engines
          .slice(1)
          .includes(engine) ||

        !enabled(
          config.data() ?? {},
          engine
        )
      ) {
        return null;
      }

      /* ====================================
         VERIFY UNPAID PREVIEW AUTHORISATION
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

          tx.update(
            ref,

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

          return null;
        }
      }

      /* CREATE UNIQUE WORKER TOKEN */

      const token =
        randomUUID();

      tx.update(
        ref,

        {
          token,

          status:
            "running",

          stage:
            "Starting",

          updated:
            Date.now(),

          attempts:
            job.get("attempts") + 1,

          retryable:
            false
        }
      );

      return token;
    }
  );
}

/* ==========================================
   RETRIEVE VERIFIED DEVELOPMENT SCOPE
   ========================================== */

export async function buildScope(
  db: Firestore,

  id: string,

  token: string
) {
  if (!validId(id) || !token) {
    throw Error(
      "Invalid worker"
    );
  }

  return db.runTransaction(
    async tx => {
      const job = await tx.get(
        db.collection(
          "coreBuildJobs"
        ).doc(id)
      );

      /* VERIFY CURRENT WORKER TOKEN */

      if (
        job.get("status") !==
          "running" ||

        job.get("token") !== token
      ) {
        throw Error(
          "Stale worker"
        );
      }

      const scope =
        job.get("scope");

      const f =
        job.get("finance");

      const owner =
        scope?.owner ?? f?.owner;

      const project =
        scope?.project ?? f?.project;

      const mode =
        scope?.mode ?? f?.mode;

      /* ====================================
         VERIFY CURRENT PREVIEW PERMISSION
         ==================================== */

      const preview =
        isPreviewJob(job);

      if (preview) {
        await checkPreviewWorker(
          db,
          tx,
          job
        );
      }

      if (!scope && !f) {
        return null;
      }

      /* VERIFY DEMONSTRATION SCOPE */

      if (
        scope &&

        (
          scope.delivery !== "demo" ||

          scope.quoteId !== id
        )
      ) {
        throw Error(
          "Invalid scope"
        );
      }

      /* ====================================
         EXISTING PURCHASED PROJECT ACCESS
         ==================================== */

      if (!preview) {
        const p = await tx.get(
          db.collection(
            "appBuilderPurchases"
          ).doc(project)
        );

        if (
          p.get("ownerUid") !== owner ||

          environment(
            p.get("mode"),

            p.get("status")
          ) !== mode
        ) {
          throw Error(
            "Ownership changed"
          );
        }
      }

      /* ====================================
         FINANCIAL DATABASE PERMISSIONS
         ==================================== */

      if (f) {
        const book = await tx.get(
          db.collection(
            "customerFinanceBooks"
          ).doc(f.book)
        );

        if (
          f.owner !== owner ||

          f.project !== project ||

          f.mode !== mode ||

          book.get("owner") !== owner ||

          book.get("project") !== project ||

          book.get("mode") !== mode
        ) {
          throw Error(
            "Book mismatch"
          );
        }
      }

      /* RETURN VERIFIED DEVELOPMENT SCOPE */

      return {
        scope: scope as
          | (
              Omit<
                RequestScope,
                "finance"
              > & {
                delivery: "demo";

                quoteId: string;

                assistant: true;

                voice: true;
              }
            )
          | undefined,

        engine:
          job.get("engine"),

        pricing:
          job.get("pricing"),

        finance:
          f
            ? {
                ...f,

                selected:
                  normalise(
                    f.selected
                  )
              }
            : null
      };
    }
  );
}

/* ==========================================
   RETRIEVE FINANCIAL DEVELOPMENT SCOPE
   ========================================== */

export async function financialScope(
  db: Firestore,

  id: string,

  token: string
) {
  return (
    (
      await buildScope(
        db,
        id,
        token
      )
    )?.finance ?? null
  );
}

/* ==========================================
   DEVELOPMENT PROGRESS REPORTING
   ========================================== */

export async function report(
  db: Firestore,

  id: string,

  token: string,

  data: Pick<
    Job,

    | "progress"

    | "stage"

    | "tokens"

    | "costCents"

    | "retryable"
  > & {
    status:
      | "running"
      | "failed"
      | "completed";
  }
) {
  const {
    status,

    stage,

    progress,

    tokens,

    costCents,

    retryable
  } = data;

  /* VERIFY PROGRESS INFORMATION */

  if (
    !validId(id) ||

    !token ||

    ![
      "running",
      "failed",
      "completed"
    ].includes(status) ||

    ![
      progress,
      tokens,
      costCents
    ].every(
      n =>
        Number.isSafeInteger(n) &&
        n >= 0
    ) ||

    progress > 100 ||

    (
      status === "completed"
    ) !== (
      progress === 100
    ) ||

    !stage.trim() ||

    stage.length > 180
  ) {
    throw Error(
      "Invalid progress"
    );
  }

  const ref = db.collection(
    "coreBuildJobs"
  ).doc(id);

  await db.runTransaction(
    async tx => {
      const job =
        await tx.get(ref);

      /* PREVENT STALE PROGRESS UPDATES */

      if (
        job.get("status") !==
          "running" ||

        job.get("token") !== token ||

        tokens <
          job.get("tokens") ||

        costCents <
          job.get("costCents") ||

        progress <
          job.get("progress")
      ) {
        throw Error(
          "Stale report"
        );
      }

      /* ENFORCE STRUCTURED DEVELOPMENT TASKS */

      if (
        job.get("scope") &&

        (
          status === "completed" ||

          job.get("workflow")
        )
      ) {
        throw Error(
          "Use the demo task runner"
        );
      }

      /* RECHECK UNPAID PREVIEW PERMISSIONS */

      if (isPreviewJob(job)) {
        await checkPreviewWorker(
          db,
          tx,
          job
        );
      }

      /* SAVE DEVELOPMENT PROGRESS */

      const update = {
        status,

        stage,

        progress,

        tokens,

        costCents,

        updated:
          Date.now(),

        retryable:
          status === "failed" &&
          retryable === true
      };

      tx.update(
        ref,

        {
          ...update,

          token:
            status === "running"
              ? token
              : null
        }
      );

      /* RECORD COMPLETED WORKER ATTEMPTS */

      if (status !== "running") {
        tx.create(
          ref.collection(
            "attempts"
          ).doc(token),

          update
        );
      }
    }
  );
}
