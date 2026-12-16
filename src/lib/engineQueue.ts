import "server-only";

import {
  randomUUID,
  createHash
} from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  normalise,
  safeId,
  environment,
  type Feature
} from "./projectFinance";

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

export const validId = (
  id: string
) =>
  typeof id === "string" &&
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

// Trusted service only.
// Supply the authorised scope from
// the approved build.

export async function enqueue(
  db: Firestore,

  id: string,

  engine: Job["engine"],

  approval?: Approval
) {
  if (
    !validId(id) ||
    !engines.slice(1).includes(engine)
  ) {
    throw Error("Invalid build");
  }

  const ref = db
    .collection("coreBuildJobs")
    .doc(id);

  const job: Job = {
    engine,

    status: "queued",

    progress: 0,

    stage: "Waiting",

    attempts: 0,

    tokens: 0,

    costCents: 0,

    updated: Date.now(),

    retryable: false
  };

  if (approval === undefined) {
    await ref.create(job);

    return;
  }

  const {
    owner,
    project,
    version,
    mode
  } = approval;

  const selected = normalise(
    approval.selected
  );

  if (
    !safeId(owner) ||
    !safeId(project) ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    !selected.length ||
    ![
      "test",
      "live"
    ].includes(mode)
  ) {
    throw Error(
      "Invalid approved scope"
    );
  }

  const key = createHash("sha256")
    .update(
      JSON.stringify([
        owner,
        project,
        mode
      ])
    )
    .digest("hex");

  const book = db
    .collection("customerFinanceBooks")
    .doc(key);

  await db.runTransaction(
    async tx => {
      const customer = db
        .collection("customers")
        .doc(owner);

      const [
        profile,
        user,
        p,
        plan,
        existing
      ] = await tx.getAll(
        customer,

        db
          .collection("users")
          .doc(owner),

        db
          .collection("appBuilderPurchases")
          .doc(project),

        customer
          .collection("financePlans")
          .doc(project),

        book
      );

      if (
        !profile.exists ||
        user.get("role") !== "customer" ||
        !p.exists ||
        p.get("ownerUid") !== owner ||
        environment(
          p.get("mode"),
          p.get("status")
        ) !== mode ||
        !plan.exists ||
        plan.get("by") !== owner ||
        plan.get("version") !== version ||
        plan.get("mode") !== mode ||
        JSON.stringify(
          plan.get("selected")
        ) !== JSON.stringify(selected)
      ) {
        throw Error(
          "Project or approved scope changed"
        );
      }

      if (existing.exists) {
        if (
          existing.get("owner") !== owner ||
          existing.get("project") !== project ||
          existing.get("mode") !== mode
        ) {
          throw Error(
            "Book mismatch"
          );
        }
      } else {
        tx.create(book, {
          owner,

          project,

          mode,

          created: Date.now()
        });
      }

      tx.create(ref, {
        ...job,

        finance: {
          owner,

          project,

          mode,

          version,

          selected,

          book: key,

          currency: "ZAR",

          assistant: true,

          voice: true
        }
      });
    }
  );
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
        job.get("status") !== "queued" ||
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

// Called by the authorised worker
// before generating financial features.

export async function financialScope(
  db: Firestore,

  id: string,

  token: string
) {
  if (!validId(id) || !token) {
    throw Error("Invalid worker");
  }

  return db.runTransaction(
    async tx => {
      const job = await tx.get(
        db
          .collection("coreBuildJobs")
          .doc(id)
      );

      if (
        job.get("status") !== "running" ||
        job.get("token") !== token
      ) {
        throw Error(
          "Stale worker"
        );
      }

      const scope = job.get("finance");

      if (!scope) {
        return null;
      }

      const [p, book] = await tx.getAll(
        db
          .collection("appBuilderPurchases")
          .doc(scope.project),

        db
          .collection("customerFinanceBooks")
          .doc(scope.book)
      );

      if (
        p.get("ownerUid") !== scope.owner ||
        book.get("owner") !== scope.owner ||
        book.get("project") !== scope.project ||
        book.get("mode") !== scope.mode ||
        environment(
          p.get("mode"),
          p.get("status")
        ) !== scope.mode
      ) {
        throw Error(
          "Ownership changed"
        );
      }

      return {
        ...scope,

        selected: normalise(
          scope.selected
        )
      };
    }
  );
}

// Usage totals remain cumulative
// across all attempts for a build.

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
        job.get("status") !== "running" ||
        job.get("token") !== token ||
        tokens < job.get("tokens") ||
        costCents < job.get("costCents") ||
        progress < job.get("progress")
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
