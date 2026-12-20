import "server-only";

import {
  createHash
} from "node:crypto";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  environment,
  safeId
} from "./projectFinance";

import {
  buildScope
} from "./engineQueue";

import type {
  Note
} from "./memorySearch";

type Scope = {
  owner: string;

  project: string;

  mode: string;
};

type Entry = {
  key: string;

  kind: string;

  text: string;
};

type Worker = {
  id: string;

  token: string;
};

const kinds = [
  "Message",

  "Business",

  "Design",

  "Requirement",

  "Integration"
];

export class MemoryError extends Error {
  status: number;

  constructor(
    status: number,

    message: string
  ) {
    super(message);

    this.status = status;
  }
}

const hash = (
  ...parts: string[]
) =>
  createHash("sha256")
    .update(
      JSON.stringify(parts)
    )
    .digest("hex");

function deny(): never {
  throw new MemoryError(
    403,

    "Project memory unavailable."
  );
}

async function workspace(
  db: Firestore,

  tx: Transaction,

  scope: Scope
) {
  const {
    owner,

    project,

    mode
  } = scope;

  if (
    !owner ||

    owner.includes("/") ||

    !safeId(project) ||

    (
      mode !== "live" &&

      mode !== "test"
    )
  ) {
    deny();
  }

  const key = hash(
    owner,

    project,

    mode
  );

  const root = db.collection(
    "coreProjectMemory"
  ).doc(key);

  const [
    profile,

    user,

    purchase,

    head
  ] = await tx.getAll(
    db.collection(
      "customers"
    ).doc(owner),

    db.collection(
      "users"
    ).doc(owner),

    db.collection(
      "appBuilderPurchases"
    ).doc(project),

    root
  );

  // Confirm that the customer account
  // and project ownership remain valid.

  if (
    !profile.exists ||

    user.get("role") !== "customer" ||

    purchase.get("ownerUid") !== owner
  ) {
    deny();
  }

  // Keep demonstration and live memory
  // environments separated.

  if (
    environment(
      purchase.get("mode"),

      purchase.get("status")
    ) !== mode
  ) {
    throw new MemoryError(
      409,

      "Project environment is unconfirmed or changed."
    );
  }

  const latest = head.exists
    ? head.get("latest")
    : 0;

  // Verify the stored workspace itself.

  if (
    head.exists &&

    (
      head.get("owner") !== owner ||

      head.get("project") !== project ||

      head.get("mode") !== mode ||

      !Number.isSafeInteger(latest) ||

      latest < 0
    )
  ) {
    deny();
  }

  const events = root.collection(
    "events"
  );

  // Never recreate a missing workspace
  // over existing orphaned memory.

  if (
    !head.exists &&

    !(
      await tx.get(
        events.limit(1)
      )
    ).empty
  ) {
    deny();
  }

  return {
    root,

    events,

    latest,

    key
  };
}

function note(
  data: FirebaseFirestore.DocumentData,

  key: string,

  latest: number
): Note {
  const {
    seq,

    at,

    kind,

    text
  } = data;

  if (
    (
      "workspace" in data &&

      data.workspace !== key
    ) ||

    !Number.isSafeInteger(seq) ||

    seq < 1 ||

    seq > latest ||

    !Number.isSafeInteger(at) ||

    at < 0 ||

    !(
      kind === "CORE" ||

      kinds.includes(kind)
    ) ||

    typeof text !== "string" ||

    !text.trim() ||

    text.length > 2000
  ) {
    deny();
  }

  // Return only approved memory fields.

  return {
    seq,

    at,

    kind,

    text
  };
}

export async function memoryPage(
  db: Firestore,

  tx: Transaction,

  scope: Scope,

  before: number,

  size: 20 | 100
) {
  if (
    !Number.isSafeInteger(before) ||

    before < 0
  ) {
    throw new MemoryError(
      400,

      "Invalid history page."
    );
  }

  const {
    events,

    latest,

    key
  } = await workspace(
    db,

    tx,

    scope
  );

  if (!latest) {
    return {
      rows: [] as Note[],

      next: 0
    };
  }

  const query = events.orderBy(
    "seq",

    "desc"
  );

  const page = await tx.get(
    (
      before

        ? query.startAfter(before)

        : query
    ).limit(size + 1)
  );

  const rows = page.docs
    .slice(0, size)

    .map(
      doc =>
        note(
          doc.data(),

          key,

          latest
        )
    );

  return {
    rows,

    next:
      page.size > size

        ? rows[size - 1].seq

        : 0
  };
}

async function access(
  db: Firestore,

  scope: Scope,

  before: number,

  entry?: Entry,

  worker?: Worker
) {
  if (
    !Number.isSafeInteger(before) ||

    before < 0 ||

    !safeId(scope.project)
  ) {
    throw new MemoryError(
      400,

      "Invalid project or history page."
    );
  }

  if (
    entry &&

    (
      !safeId(entry.key) ||

      typeof entry.text !== "string" ||

      !entry.text.trim() ||

      entry.text.length > 2000 ||

      !(
        worker

          ? entry.kind === "CORE"

          : kinds.includes(entry.kind)
      )
    )
  ) {
    throw new MemoryError(
      400,

      "Check the category and enter 1–2,000 characters."
    );
  }

  return db.runTransaction(
    async tx => {
      if (!entry) {
        return memoryPage(
          db,

          tx,

          scope,

          before,

          20
        );
      }

      const {
        owner,

        project,

        mode
      } = scope;

      const {
        root,

        events,

        key,

        latest
      } = await workspace(
        db,

        tx,

        scope
      );

      // Development workers must still
      // hold the correct active job token.

      if (worker) {
        const job = await tx.get(
          db.collection(
            "coreBuildJobs"
          ).doc(worker.id)
        );

        const assigned =
          job.get("scope");

        if (
          job.get("status") !==
            "running" ||

          job.get("token") !==
            worker.token ||

          assigned?.owner !== owner ||

          assigned.project !== project ||

          assigned.mode !== mode ||

          assigned.quoteId !==
            worker.id ||

          assigned.delivery !==
            "demo"
        ) {
          throw new MemoryError(
            409,

            "Worker access expired."
          );
        }
      }

      const ref = events.doc(
        hash(
          worker
            ? "worker"
            : "customer",

          worker?.id ?? "",

          entry.key
        )
      );

      const old =
        await tx.get(ref);

      const text =
        entry.text.trim();

      // Repeated submission of an identical
      // message returns the original result.

      if (old.exists) {
        const saved = note(
          old.data()!,

          key,

          latest
        );

        if (
          saved.kind !== entry.kind ||

          saved.text !== text
        ) {
          throw new MemoryError(
            409,

            "This message ID was already used."
          );
        }

        return {
          saved: saved.seq,

          rows: undefined
        };
      }

      const seq = latest + 1;

      if (!Number.isSafeInteger(seq)) {
        deny();
      }

      tx.set(
        root,

        {
          owner,

          project,

          mode,

          latest: seq
        },

        {
          merge: true
        }
      );

      tx.create(
        ref,

        {
          workspace: key,

          seq,

          kind: entry.kind,

          text,

          at: Date.now()
        }
      );

      return {
        saved: seq,

        rows: undefined
      };
    }
  );
}

export function customerMemory(
  db: Firestore,

  scope: Scope,

  before: number,

  entry?: Entry
) {
  return access(
    db,

    scope,

    before,

    entry
  );
}

export async function recordCoreReply(
  db: Firestore,

  id: string,

  token: string,

  key: string,

  text: string
) {
  const build =
    await buildScope(
      db,

      id,

      token
    );

  if (!build?.scope) {
    throw Error(
      "Missing demo scope"
    );
  }

  return access(
    db,

    build.scope,

    0,

    {
      key,

      text,

      kind: "CORE"
    },

    {
      id,

      token
    }
  );
}
