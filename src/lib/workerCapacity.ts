import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  authenticate,
  workerRecord,
  workerRef,
  type Worker,
  type WorkerKey
} from "./workerRegistry";

import {
  fingerprint
} from "./uploadShield";

export const heartbeatMs = 30000;

export const leaseMs = 90000;

export function capacity(
  w: Worker,

  now = Date.now()
) {
  const online =
    w.state !== "revoked" &&

    w.seen > 0 &&

    w.seen <= now &&

    now - w.seen < leaseMs;

  const active =
    w.slots.length;

  const overdue =
    w.slots.filter(
      s => s.until <= now
    ).length;

  const available =
    online &&

    w.state === "ready" &&

    !overdue

      ? Math.max(
          0,

          Math.min(
            w.limit,
            w.capacity
          ) - active
        )

      : 0;

  return {
    online,

    active,

    overdue,

    available
  };
}

export async function heartbeat(
  db: Firestore,

  key: WorkerKey,

  reported: number
) {
  if (
    !Number.isSafeInteger(reported) ||

    reported < 0 ||

    reported > 8
  ) {
    throw Error(
      "Invalid capacity"
    );
  }

  const ref =
    workerRef(db, key.id);

  return db.runTransaction(
    async tx => {
      const w = workerRecord(
        key.id,

        (
          await tx.get(ref)
        ).data()
      );

      authenticate(w, key);

      const now = Date.now();

      const expired =
        w.slots.filter(
          s => s.until <= now
        );

      const done =
        new Set<string>();

      if (expired.length) {
        const docs =
          await tx.getAll(
            ...expired.map(
              s =>
                db.doc(
                  "coreBuildJobs/" +
                    s.job
                )
            )
          );

        docs.forEach(
          (d, i) => {
            const token =
              d.get("token");

            if (
              !d.exists ||

              d.get("status") !==
                "running" ||

              (
                typeof token ===
                  "string" &&

                fingerprint(token) !==
                  expired[i].proof
              )
            ) {
              done.add(
                expired[i].job
              );
            }
          }
        );
      }

      const patch = {
        seen: now,

        capacity: reported,

        slots: w.slots.filter(
          s => !done.has(s.job)
        )
      };

      tx.update(ref, patch);

      return {
        state: w.state,

        ...capacity(
          {
            ...w,
            ...patch
          },

          now
        )
      };
    }
  );
}
