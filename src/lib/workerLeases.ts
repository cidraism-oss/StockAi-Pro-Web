import "server-only";

import type {
  Firestore,
  Transaction,
  DocumentSnapshot
} from "firebase-admin/firestore";

import {
  authenticate,
  workerRecord,
  workerRef,
  type WorkerKey
} from "./workerRegistry";

import {
  capacity,
  leaseMs
} from "./workerCapacity";

import {
  fingerprint
} from "./uploadShield";

export async function reserve(
  db: Firestore,

  tx: Transaction,

  key: WorkerKey,

  job: DocumentSnapshot,

  token: string
) {
  const ref = workerRef(
    db,
    key.id
  );

  const w = workerRecord(
    key.id,

    (
      await tx.get(ref)
    ).data()
  );

  authenticate(w, key);

  const now = Date.now();

  if (
    !capacity(w, now).available ||

    !token ||

    !job.exists ||

    !/^([A-Za-z0-9-]{1,100})$/.test(
      job.id
    ) ||

    job.ref.path !==
      "coreBuildJobs/" + job.id ||

    job.get("status") !== "queued" ||

    job.get("engine") !== "website" ||

    job.get("scope.mode") !== key.mode ||

    job.get("scope.delivery") !==
      "demo" ||

    job.get("scope.quoteId") !==
      job.id ||

    job.get("active") ||

    job.get("token") ||

    job.get("retryAt") ||

    w.slots.some(
      s => s.job === job.id
    )
  ) {
    return false;
  }

  tx.update(
    ref,

    {
      slots: [
        ...w.slots,

        {
          job: job.id,

          proof:
            fingerprint(token),

          until:
            now + leaseMs
        }
      ]
    }
  );

  return true;
}

export async function maintain(
  db: Firestore,

  key: WorkerKey,

  id: string,

  token: string,

  release = false
) {
  if (
    !/^[A-Za-z0-9-]{1,100}$/.test(
      id
    ) ||

    !token
  ) {
    return false;
  }

  const ref = workerRef(
    db,
    key.id
  );

  return db.runTransaction(
    async tx => {
      const [
        row,
        job
      ] = await tx.getAll(
        ref,

        db.doc(
          "coreBuildJobs/" + id
        )
      );

      const w = workerRecord(
        key.id,
        row.data()
      );

      authenticate(w, key);

      const slot = w.slots.find(
        s =>
          s.job === id &&

          s.proof ===
            fingerprint(token)
      );

      if (!slot) {
        return false;
      }

      const running =
        job.get("status") ===
          "running" &&

        job.get("token") === token;

      if (release) {
        if (running) {
          return false;
        }

        tx.update(
          ref,

          {
            slots: w.slots.filter(
              s => s !== slot
            )
          }
        );

        return true;
      }

      const now = Date.now();

      if (
        !running ||

        !capacity(w, now).online ||

        slot.until <= now ||

        ![
          "ready",
          "draining"
        ].includes(w.state) ||

        job.get("scope.mode") !==
          key.mode ||

        job.get("engine") !==
          "website"
      ) {
        return false;
      }

      tx.update(
        ref,

        {
          slots: w.slots.map(
            s =>
              s === slot
                ? {
                    ...s,

                    until:
                      now + leaseMs
                  }
                : s
          )
        }
      );

      return true;
    }
  );
}
