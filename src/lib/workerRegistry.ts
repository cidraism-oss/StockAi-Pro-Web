import "server-only";

import {
  randomBytes,
  timingSafeEqual
} from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  fingerprint
} from "./uploadShield";

export type WorkerKey = {
  id: string;
  secret: string;
  mode: "test" | "live";
  image: string;
};

export type WorkerState =
  | "pending"
  | "ready"
  | "draining"
  | "revoked";

export type Slot = {
  job: string;
  proof: string;
  until: number;
};

export type Worker = {
  id: string;

  mode: WorkerKey["mode"];

  image: string;

  proof: string;

  state: WorkerState;

  limit: number;

  capacity: number;

  seen: number;

  version: number;

  slots: Slot[];
};

export const validWorker = (
  id: unknown
): id is string =>
  typeof id === "string" &&
  /^[a-z][a-z0-9-]{2,47}$/.test(id);

export const validHash = (
  v: unknown
): v is string =>
  typeof v === "string" &&
  /^[a-f0-9]{64}$/.test(v);

export const validLimit = (
  n: number
) =>
  Number.isSafeInteger(n) &&
  n >= 1 &&
  n <= 8;

export function workerRef(
  db: Firestore,
  id: string
) {
  if (!validWorker(id)) {
    throw Error(
      "Invalid worker"
    );
  }

  return db.doc(
    "websiteWorkers/" + id
  );
}

export function workerRecord(
  id: string,
  data: unknown
): Worker {
  const w = data as Worker;

  if (
    !w ||

    !validWorker(id) ||

    w.id !== id ||

    ![
      "test",
      "live"
    ].includes(w.mode) ||

    ![
      "pending",
      "ready",
      "draining",
      "revoked"
    ].includes(w.state) ||

    !validHash(w.image) ||

    !validHash(w.proof) ||

    !validLimit(w.limit) ||

    !Number.isSafeInteger(w.version) ||

    w.version < 1 ||

    !Number.isSafeInteger(w.capacity) ||

    w.capacity < 0 ||

    w.capacity > 8 ||

    !Number.isSafeInteger(w.seen) ||

    w.seen < 0 ||

    !Array.isArray(w.slots) ||

    w.slots.length > 8 ||

    w.slots.some(
      s =>
        !s ||

        typeof s.job !== "string" ||

        !/^[A-Za-z0-9-]{1,100}$/.test(
          s.job
        ) ||

        !validHash(s.proof) ||

        !Number.isSafeInteger(
          s.until
        )
    ) ||

    new Set(
      w.slots.map(
        s => s.job
      )
    ).size !== w.slots.length
  ) {
    throw Error(
      "Invalid worker record"
    );
  }

  return w;
}

export function authenticate(
  w: Worker,
  k: WorkerKey
) {
  if (
    w.state === "revoked" ||

    w.id !== k.id ||

    w.mode !== k.mode ||

    w.image !== k.image ||

    !validHash(k.secret) ||

    !timingSafeEqual(
      Buffer.from(
        w.proof,
        "hex"
      ),

      Buffer.from(
        fingerprint(k.secret),
        "hex"
      )
    )
  ) {
    throw Error(
      "Worker denied"
    );
  }
}

export type Command = {
  id: string;

  version: number;

  action:
    | "register"
    | "enable"
    | "drain"
    | "revoke"
    | "resize"
    | "rotate";

  limit?: number;

  mode?: WorkerKey["mode"];

  image?: string;
};

export async function manageWorker(
  db: Firestore,

  uid: string,

  c: Command
) {
  if (
    !uid ||

    uid !==
      process.env.STOCKAI_OWNER_UID
  ) {
    throw Error(
      "Owner required"
    );
  }

  const ref =
    workerRef(db, c.id);

  const event = db
    .collection(
      "websiteWorkerAudit"
    )
    .doc();

  const secret =
    c.action === "register" ||
    c.action === "rotate"
      ? randomBytes(32).toString("hex")
      : null;

  return db.runTransaction(
    async tx => {
      const row =
        await tx.get(ref);

      const at = Date.now();

      const old = row.exists
        ? workerRecord(
            c.id,
            row.data()
          )
        : null;

      if (
        (old?.version ?? 0) !==
          c.version ||

        old?.state === "revoked"
      ) {
        return null;
      }

      const version = c.version + 1;

      if (
        !Number.isSafeInteger(version)
      ) {
        return null;
      }

      let next: Worker;

      if (c.action === "register") {
        if (
          old ||

          !secret ||

          !validHash(c.image) ||

          (
            c.mode !== "test" &&
            c.mode !== "live"
          ) ||

          !c.limit ||

          !validLimit(c.limit)
        ) {
          return null;
        }

        next = {
          id: c.id,

          mode: c.mode,

          image: c.image,

          limit: c.limit,

          proof:
            fingerprint(secret),

          version,

          seen: 0,

          capacity: 0,

          slots: [],

          state: "pending"
        };
      } else {
        if (!old) return null;

        next = {
          ...old,
          version
        };

        switch (c.action) {
          case "enable":
            if (
              old.state === "ready" ||

              !old.seen ||

              old.seen > at ||

              at - old.seen >= 90000 ||

              !old.capacity
            ) {
              return null;
            }

            next.state = "ready";

            break;

          case "drain":
            if (
              old.state !== "ready"
            ) {
              return null;
            }

            next.state = "draining";

            break;

          case "resize":
            if (
              !c.limit ||

              !validLimit(c.limit) ||

              c.limit === old.limit ||

              c.limit < old.slots.length
            ) {
              return null;
            }

            next.limit = c.limit;

            break;

          case "rotate":
            if (
              !secret ||

              old.slots.length ||

              old.state === "ready"
            ) {
              return null;
            }

            Object.assign(
              next,

              {
                state: "pending",

                proof:
                  fingerprint(secret),

                seen: 0,

                capacity: 0
              }
            );

            break;

          case "revoke":
            next.state = "revoked";

            next.capacity = 0;

            break;

          default:
            return null;
        }
      }

      tx.set(ref, next);

      tx.create(
        event,

        {
          id: c.id,

          by: uid,

          at,

          action: c.action,

          version,

          mode: next.mode,

          image: next.image,

          previous:
            old?.state ?? null,

          state: next.state,

          limit: next.limit,

          active: next.slots.length
        }
      );

      return {
        id: c.id,

        version,

        state: next.state,

        secret
      };
    }
  );
}
