import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

/* ==========================================
   STOCKAI-CORE AUTOMATIC RECOVERY
   ========================================== */

const idle = 180000;

const maximum = 900000;

/* ==========================================
   CONTROLLED RETRY DELAYS
   ========================================== */

export function delay(
  attempt: number
) {
  return attempt === 1
    ? 60000
    : attempt === 2
      ? 300000
      : 0;
}

/* ==========================================
   WORKER EXPIRY VALIDATION
   ========================================== */

export function expired(
  updated: number,
  deadline: number
) {
  const now = Date.now();

  return (
    !Number.isSafeInteger(updated) ||

    updated > now ||

    !(
      Number.isSafeInteger(deadline) ||
      deadline === Infinity
    ) ||

    now - updated >= idle ||

    now >= deadline
  );
}

/* ==========================================
   ACTIVE DEVELOPMENT WORKER MONITOR
   ========================================== */

export async function monitor<T>(
  db: Firestore,
  id: string,
  token: string,
  lease: string,

  work: (
    signal: AbortSignal
  ) => Promise<T>
) {
  const ref = db
    .collection("coreBuildJobs")
    .doc(id);

  const controller =
    new AbortController();

  let pending = false;

  /* WORKER HEARTBEAT */

  const timer = setInterval(
    async () => {
      if (
        pending ||
        controller.signal.aborted
      ) {
        return;
      }

      pending = true;

      try {
        await db.runTransaction(
          async tx => {
            const job =
              await tx.get(ref);

            if (
              job.get("token") !== token ||

              job.get("active.lease") !==
                lease ||

              job.get("status") !==
                "running" ||

              expired(
                job.get("updated"),

                job.get(
                  "active.deadline"
                )
              )
            ) {
              throw Error(
                "Worker expired"
              );
            }

            tx.update(ref, {
              updated: Date.now()
            });
          }
        );
      } catch {
        controller.abort();
      } finally {
        pending = false;
      }
    },

    30000
  );

  /* MAXIMUM TASK EXECUTION TIME */

  const timeout = setTimeout(
    () => controller.abort(),

    maximum
  );

  try {
    return await work(
      controller.signal
    );
  } finally {
    clearInterval(timer);
    clearTimeout(timeout);
  }
}

/* ==========================================
   RECOVER INTERRUPTED DEVELOPMENT
   ========================================== */

export async function recover(
  db: Firestore,
  id: string
) {
  const ref = db
    .collection("coreBuildJobs")
    .doc(id);

  return db.runTransaction(
    async tx => {
      const job =
        await tx.get(ref);

      const now =
        Date.now();

      if (
        job.get("scope.delivery") !==
        "demo"
      ) {
        return "skip";
      }

      const active =
        job.get("active");

      const waiting =
        job.get("retryAt");

      const running =
        job.get("status") === "running";

      const token =
        job.get("token");

      /* VERIFY RECOVERY ELIGIBILITY */

      if (running) {
        if (
          !token ||

          !expired(
            job.get("updated"),

            active
              ? active.deadline
              : Infinity
          )
        ) {
          return "skip";
        }
      } else if (
        job.get("status") !== "failed" ||

        !Number.isSafeInteger(waiting) ||

        waiting <= 0 ||

        waiting > now ||

        token
      ) {
        return "skip";
      }

      /* IDENTIFY INTERRUPTED STAGE */

      const stage =
        active?.stage ??
        job.get("retryStage");

      const task =
        stage
          ? ref.collection(
              "tasks"
            ).doc(stage)
          : null;

      const old =
        task
          ? await tx.get(task)
          : null;

      const failures =
        (
          job.get("interruptions") ?? 0
        ) + 1;

      /* DETERMINE SAFE AUTOMATIC RETRY */

      const retry =
        running

          ? (
              !active &&

              job.get(
                "workflow.version"
              ) === 1 &&

              failures <= 2
            )

          : (
              !active &&

              old?.get("status") ===
                "failed" &&

              old.get("retryable") ===
                true &&

              delay(
                old.get("attempts")
              ) > 0
            );

      const label =
        retry

          ? "Recovery queued"

          : "Review required: " +
            (
              stage ?? "worker"
            );

      /* RECORD EXPIRED WORKER */

      if (running) {
        if (
          active &&
          task &&

          old?.get("lease") ===
            active.lease
        ) {
          tx.update(task, {
            status: "failed",

            reason:
              "Worker expired. Verify side effects.",

            retryable: false,

            lease: null,

            finished: now
          });
        }

        tx.create(
          ref.collection(
            "attempts"
          ).doc(token),

          {
            status: "failed",

            stage: label,

            updated: now,

            retryable: false,

            progress:
              job.get("progress"),

            tokens:
              job.get("tokens"),

            costCents:
              job.get("costCents"),

            reason:
              "Worker expired"
          }
        );
      }

      /* UPDATE DEVELOPMENT QUEUE */

      tx.update(ref, {
        status:
          retry
            ? "queued"
            : "failed",

        stage: label,

        updated: now,

        retryable: false,

        active: null,

        token: null,

        retryAt: null,

        retryStage: null,

        interruptions:
          running
            ? failures
            : 0
      });

      return retry
        ? "queued"
        : "review";
    }
  );
}

/* ==========================================
   AUTOMATIC RECOVERY SWEEP
   ========================================== */

export async function sweep(
  db: Firestore
) {
  const jobs =
    db.collection("coreBuildJobs");

  const now =
    Date.now();

  const running = jobs
    .where(
      "scope.delivery",
      "==",
      "demo"
    )
    .where(
      "status",
      "==",
      "running"
    );

  /* CHECK STALE, EXPIRED AND DUE JOBS */

  const batches =
    await Promise.all([
      running
        .where(
          "updated",
          "<=",
          now - idle
        )
        .limit(25)
        .get(),

      running
        .where(
          "active.deadline",
          "<=",
          now
        )
        .limit(25)
        .get(),

      jobs
        .where(
          "retryAt",
          ">",
          0
        )
        .where(
          "retryAt",
          "<=",
          now
        )
        .limit(25)
        .get()
    ]);

  const counts = {
    queued: 0,
    review: 0,
    skip: 0,
    errors: 0
  };

  /* PREVENT DUPLICATE RECOVERY PROCESSING */

  const ids = new Set(
    batches.flatMap(
      batch =>
        batch.docs.map(
          document =>
            document.id
        )
    )
  );

  for (const id of ids) {
    try {
      counts[
        await recover(db, id)
      ]++;
    } catch {
      counts.errors++;
    }
  }

  return counts;
}
