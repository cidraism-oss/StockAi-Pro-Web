import "server-only";

import {
  randomUUID
} from "node:crypto";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  enabled,
  validId
} from "./engineQueue";

import {
  safeId
} from "./projectFinance";

import {
  readDemoPackage
} from "./packageWorker";

const limit = 3;

async function paused(
  db: Firestore,
  tx: Transaction
) {
  const [
    flags,
    platform
  ] = await tx.getAll(
    db.doc(
      "settings/coreEngines"
    ),

    db.doc(
      "settings/platform"
    )
  );

  return (
    !enabled(
      flags.data() ?? {},
      "website"
    ) ||

    platform.get(
      "maintenance"
    ) === true ||

    platform.get(
      "demosPaused"
    ) === true
  );
}

export async function verifyNextDemo(
  db: Firestore,

  mode: "test" | "live"
) {
  if (
    mode !== "test" &&
    mode !== "live"
  ) {
    throw Error(
      "Invalid mode"
    );
  }

  const queue = db
    .collection(
      "coreDemoDeployments"
    )
    .where(
      "mode",
      "==",
      mode
    );

  const token = randomUUID();

  const claim = await db.runTransaction(
    async tx => {
      if (
        await paused(db, tx)
      ) {
        return "paused";
      }

      const now = Date.now();

      const expired = await tx.get(
        queue
          .where(
            "status",
            "==",
            "verifying"
          )
          .where(
            "leaseUntil",
            "<=",
            now
          )
          .orderBy(
            "leaseUntil"
          )
          .limit(1)
      );

      const page = expired.empty
        ? await tx.get(
            queue
              .where(
                "status",
                "==",
                "queued"
              )
              .orderBy(
                "created"
              )
              .limit(1)
          )
        : expired;

      const row = page.docs[0];

      if (!row) {
        return "idle";
      }

      const {
        job,
        owner,
        project,
        receipt,
        attempts
      } = row.data();

      if (
        !validId(job) ||

        !safeId(owner) ||

        !safeId(project) ||

        receipt !== row.id ||

        !/^package-v1-[a-f0-9]{64}$/.test(
          row.id
        ) ||

        !Number.isSafeInteger(
          attempts
        ) ||

        attempts < 0 ||

        attempts >= limit
      ) {
        tx.update(
          row.ref,
          {
            status:
              "verification_failed",

            reason:
              "Invalid entry or retry limit",

            lease: null,

            leaseUntil: null,

            updated: now
          }
        );

        return "verification_failed";
      }

      const attempt =
        attempts + 1;

      tx.update(
        row.ref,
        {
          status: "verifying",

          lease: token,

          leaseUntil:
            now + 180000,

          attempts: attempt,

          updated: now,

          reason: null
        }
      );

      return {
        ref: row.ref,

        job,

        owner,

        project,

        receipt,

        attempt
      };
    }
  );

  if (
    typeof claim === "string"
  ) {
    return claim;
  }

  const {
    ref,
    job,
    owner,
    project,
    receipt,
    attempt
  } = claim;

  let count = 0;

  try {
    const files =
      await readDemoPackage(
        db,

        job,

        {
          owner,
          project,
          mode
        },

        receipt
      );

    count = files.size;
  } catch {
    // Never return package contents
    // or internal errors to the scheduler.
  }

  return db.runTransaction(
    async tx => {
      const row =
        await tx.get(ref);

      const stopped =
        await paused(db, tx);

      const now = Date.now();

      if (
        row.get("status") !==
          "verifying" ||

        row.get("lease") !==
          token ||

        !Number.isSafeInteger(
          row.get("leaseUntil")
        ) ||

        row.get("leaseUntil") <=
          now ||

        row.get("attempts") !==
          attempt ||

        row.get("job") !==
          job ||

        row.get("owner") !==
          owner ||

        row.get("project") !==
          project ||

        row.get("mode") !==
          mode ||

        row.get("receipt") !==
          receipt
      ) {
        return "stale";
      }

      const common = {
        updated: now,

        lease: null,

        leaseUntil: null
      };

      if (stopped) {
        tx.update(
          ref,
          {
            ...common,

            status: "queued",

            attempts:
              attempt - 1
          }
        );

        return "paused";
      }

      if (!count) {
        const status =
          attempt >= limit
            ? "verification_failed"
            : "queued";

        tx.update(
          ref,
          {
            ...common,

            status,

            reason:
              "Package verification unsuccessful"
          }
        );

        return status;
      }

      tx.update(
        ref,
        {
          ...common,

          status: "verified",

          verifiedAt: now,

          fileCount: count,

          reason: null
        }
      );

      return "verified";
    }
  );
}
