import "server-only";

import {
  randomUUID
} from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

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

export const validId = (
  id: string
) =>
  /^[A-Za-z0-9-]{1,100}$/.test(id);

export function enabled(
  flags: Record<string, unknown>,
  key: string
) {
  return (
    flags.core === true &&
    flags[key] === true
  );
}

// Trusted workers only.
// The ID refers to an authorised build request.

export async function enqueue(
  db: Firestore,
  id: string,
  engine: Job["engine"]
) {
  if (
    !validId(id) ||
    !engines.slice(1).includes(engine)
  ) {
    throw Error("Invalid build");
  }

  await db
    .collection("coreBuildJobs")
    .doc(id)
    .create({
      engine,

      status: "queued",

      progress: 0,

      stage: "Waiting",

      attempts: 0,

      tokens: 0,

      costCents: 0,

      updated: Date.now(),

      retryable: false
    });
}

export async function claim(
  db: Firestore,
  id: string
) {
  if (!validId(id)) {
    throw Error("Invalid build");
  }

  const ref = db
    .collection("coreBuildJobs")
    .doc(id);

  return db.runTransaction(
    async tx => {
      const [config, job] =
        await tx.getAll(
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

      const token = randomUUID();

      tx.update(ref, {
        token,

        status: "running",

        stage: "Starting",

        updated: Date.now(),

        attempts:
          job.get("attempts") + 1,

        retryable: false
      });

      return token;
    }
  );
}

// Usage totals are cumulative across
// all attempts for this build.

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

  const ref = db
    .collection("coreBuildJobs")
    .doc(id);

  await db.runTransaction(
    async tx => {
      const job = await tx.get(ref);

      if (
        job.get("status") !==
          "running" ||
        job.get("token") !== token ||
        tokens < job.get("tokens") ||
        costCents <
          job.get("costCents") ||
        progress <
          job.get("progress")
      ) {
        throw Error(
          "Stale report"
        );
      }

      const update = {
        status,

        stage,

        progress,

        tokens,

        costCents,

        updated: Date.now(),

        retryable:
          status === "failed" &&
          retryable === true
      };

      tx.update(ref, {
        ...update,

        token:
          status === "running"
            ? token
            : null
      });

      if (status !== "running") {
        tx.create(
          ref
            .collection("attempts")
            .doc(token),

          update
        );
      }
    }
  );
}
