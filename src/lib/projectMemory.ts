import "server-only";

import { createHash } from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  environment,
  safeId
} from "./projectFinance";

import {
  buildScope
} from "./engineQueue";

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

export class MemoryError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

function hash(...parts: string[]) {
  return createHash("sha256")
    .update(JSON.stringify(parts))
    .digest("hex");
}

async function access(
  db: Firestore,
  s: Scope,
  before: number,
  entry?: Entry,
  worker?: Worker
) {
  const {
    owner,
    project,
    mode
  } = s;

  if (
    !safeId(project) ||
    !Number.isSafeInteger(before) ||
    before < 0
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
          ? ["CORE"]
          : [
              "Message",
              "Business",
              "Design",
              "Requirement",
              "Integration"
            ]
      ).includes(entry.kind)
    )
  ) {
    throw new MemoryError(
      400,
      "Check the category and enter 1–2,000 characters."
    );
  }

  return db.runTransaction(async tx => {
    const [
      profile,
      user,
      purchase
    ] = await tx.getAll(
      db.collection("customers").doc(owner),

      db.collection("users").doc(owner),

      db.collection(
        "appBuilderPurchases"
      ).doc(project)
    );

    if (
      !profile.exists ||
      user.get("role") !== "customer" ||
      purchase.get("ownerUid") !== owner
    ) {
      throw new MemoryError(
        403,
        "Project unavailable."
      );
    }

    const actual = environment(
      purchase.get("mode"),
      purchase.get("status")
    );

    if (
      actual === "unconfirmed" ||
      actual !== mode
    ) {
      throw new MemoryError(
        409,
        "Project environment is unconfirmed or changed."
      );
    }

    if (worker) {
      const job = await tx.get(
        db.collection(
          "coreBuildJobs"
        ).doc(worker.id)
      );

      const scope = job.get("scope");

      if (
        job.get("status") !== "running" ||
        job.get("token") !== worker.token ||
        scope?.owner !== owner ||
        scope.project !== project ||
        scope.mode !== mode
      ) {
        throw new MemoryError(
          409,
          "Worker access expired."
        );
      }
    }

    const root = db.collection(
      "coreProjectMemory"
    ).doc(
      hash(owner, project, mode)
    );

    const events = root.collection(
      "events"
    );

    const head = await tx.get(root);

    const latest =
      head.get("latest") ?? 0;

    if (entry) {
      const {
        key,
        kind,
        text
      } = entry;

      const ref = events.doc(
        hash(
          worker ? "worker" : "customer",
          worker?.id ?? "",
          key
        )
      );

      const old = await tx.get(ref);

      if (old.exists) {
        if (
          old.get("kind") !== kind ||
          old.get("text") !== text.trim()
        ) {
          throw new MemoryError(
            409,
            "This message ID was already used."
          );
        }

        return {
          saved: old.get("seq")
        };
      }

      const seq = latest + 1;

      tx.set(root, {
        owner,
        project,
        mode,
        latest: seq
      });

      tx.create(ref, {
        seq,
        kind,
        text: text.trim(),
        at: Date.now()
      });

      return {
        saved: seq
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
      ).limit(21)
    );

    const rows = page.docs
      .slice(0, 20)
      .map(d => d.data());

    return {
      rows,

      next:
        page.size > 20
          ? rows[19].seq
          : 0
    };
  });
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
  const build = await buildScope(
    db,
    id,
    token
  );

  if (!build?.scope) {
    throw new Error(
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
