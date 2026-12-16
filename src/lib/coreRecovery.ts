import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

const idle = 180000;

const maximum = 900000;

export function delay(
  attempt: number
) {
  return attempt === 1
    ? 60000
    : attempt === 2
      ? 300000
      : 0;
}

export async function monitor<T>(
  db: Firestore,
  id: string,
  token: string,
  lease: string,

  work: (
    signal: AbortSignal
  ) => Promise<T>
) {
  const ref = db.collection(
    "coreBuildJobs"
  ).doc(id);

  const controller =
    new AbortController();

  let pending = false;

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
            const job = await tx.get(
              ref
            );

            const now = Date.now();

            if (
              job.get("token") !== token ||

              job.get(
                "active.lease"
              ) !== lease ||

              job.get(
                "status"
              ) !== "running" ||

              now >= job.get(
                "active.deadline"
              ) ||

              now - job.get(
                "updated"
              ) >= idle
            ) {
              throw Error(
                "Worker expired"
              );
            }

            tx.update(ref, {
              updated: now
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

export function expired(
  updated: number,
  deadline: number
) {
  return (
    Date.now() - updated >= idle ||

    Date.now() >= deadline
  );
}

export async function recover(
  db: Firestore,
  id: string
) {
  const ref = db.collection(
    "coreBuildJobs"
  ).doc(id);

  return db.runTransaction(
    async tx => {
      const job = await tx.get(ref);

      const now = Date.now();

      if (
        job.get(
          "scope.delivery"
        ) !== "demo"
      ) {
        return "skip";
      }

      const active = job.get(
        "active"
      );

      const waiting = job.get(
        "retryAt"
      );

      const running =
        job.get("status") === "running";

      const token = job.get(
        "token"
      );

      if (running) {
        if (
          !token ||

          !expired(
            job.get("updated"),

            active?.deadline ??
              Infinity
          )
        ) {
          return "skip";
        }
      } else if (
        job.get(
          "status"
        ) !== "failed" ||

        !waiting ||

        waiting > now ||

        token
      ) {
        return "skip";
      }

      const stage =
        active?.stage ??
        job.get("retryStage");

      const task = stage
        ? ref.collection(
            "tasks"
          ).doc(stage)
        : null;

      const old = task
        ? await tx.get(task)
        : null;

      const failures =
        (
          job.get(
            "interruptions"
          ) ?? 0
        ) + 1;

      const retry = running
        ? (
            !active &&

            job.get(
              "workflow.version"
            ) === 1 &&

            failures <= 2
          )
        : (
            !active &&

            old?.get(
              "status"
            ) === "failed" &&

            old.get(
              "retryable"
            ) === true &&

            delay(
              old.get("attempts")
            ) > 0
          );

      const status = retry
        ? "queued"
        : "failed";

      const label = retry
        ? "Recovery queued"
        : "Review required: " +
          (stage ?? "worker");

      const update = {
        status,

        stage: label,

        updated: now,

        retryable: false,

        active: null,

        token: null,

        retryAt: null,

        retryStage: null
      };

      if (running) {
        if (
          active &&
          task &&

          old?.get(
            "lease"
          ) === active.lease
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

      tx.update(ref, {
        ...update,

        interruptions:
          running ? failures : 0
      });

      return retry
        ? "queued"
        : "review";
    }
  );
}

export async function sweep(
  db: Firestore
) {
  const jobs = db.collection(
    "coreBuildJobs"
  );

  const [
    stale,
    due
  ] = await Promise.all([
    jobs
      .where(
        "scope.delivery",
        "==",
        "demo"
      )
      .where(
        "status",
        "==",
        "running"
      )
      .where(
        "updated",
        "<=",
        Date.now() - idle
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
        Date.now()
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

  for (
    const doc of [
      ...stale.docs,
      ...due.docs
    ]
  ) {
    try {
      counts[
        await recover(
          db,
          doc.id
        )
      ]++;
    } catch {
      counts.errors++;
    }
  }

  return counts;
}
