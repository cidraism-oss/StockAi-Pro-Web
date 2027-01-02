import "server-only";

import {
  randomUUID
} from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  fingerprint,
  type Scope
} from "./knowledgePrivacy";

import {
  readDemoPackage
} from "./packageWorker";

import {
  archiveId,
  archivePackage,
  destination,
  type Archive
} from "./storageRouter";

import type {
  Provider
} from "./storageUsage";

const collection =
  "websiteStorageMigrations";

function owner(
  uid: string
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
}

export async function queueMigration(
  db: Firestore,

  uid: string,

  s: Scope,

  job: string,

  receipt: string,

  provider: Provider
) {
  owner(uid);

  const scope = {
    owner: s.owner,

    project: s.project,

    mode: s.mode
  };

  const archive = {
    scope,

    job,

    receipt,

    ...await destination(
      db,
      provider
    )
  };

  const id =
    archiveId(archive);

  const ref = db
    .collection(collection)
    .doc(id);

  await readDemoPackage(
    db,

    job,

    scope,

    receipt
  );

  return db.runTransaction(
    async tx => {
      const row =
        await tx.get(ref);

      if (row.exists) {
        return {
          id,

          status:
            row.get("status")
        };
      }

      tx.create(
        ref,

        {
          archive,

          uid,

          status: "queued",

          attempts: 0,

          at: Date.now()
        }
      );

      return {
        id,

        status: "queued"
      };
    }
  );
}

export async function retryMigration(
  db: Firestore,

  uid: string,

  id: string
) {
  owner(uid);

  if (!fingerprint(id)) {
    throw Error(
      "Invalid migration"
    );
  }

  const ref = db
    .collection(collection)
    .doc(id);

  await db.runTransaction(
    async tx => {
      const row =
        await tx.get(ref);

      if (
        row.get("status") !==
          "failed" &&

        !(
          row.get("status") ===
            "running" &&

          row.get("until") <=
            Date.now()
        )
      ) {
        throw Error(
          "Migration unavailable"
        );
      }

      tx.update(
        ref,

        {
          status: "queued",

          uid,

          lease: null,

          until: null,

          at: Date.now()
        }
      );
    }
  );
}

export async function migratePackage(
  db: Firestore,

  id: string
) {
  if (!fingerprint(id)) {
    throw Error(
      "Invalid migration"
    );
  }

  const ref = db
    .collection(collection)
    .doc(id);

  const lease =
    randomUUID();

  const archive =
    await db.runTransaction(
      async tx => {
        const row =
          await tx.get(ref);

        if (
          row.get("status") !==
            "queued"
        ) {
          return null;
        }

        owner(
          row.get("uid")
        );

        const a: Archive =
          row.get("archive");

        if (archiveId(a) !== id) {
          throw Error(
            "Migration changed"
          );
        }

        tx.update(
          ref,

          {
            status: "running",

            lease,

            until:
              Date.now() + 300000,

            attempts:
              row.get("attempts") + 1
          }
        );

        return a;
      }
    );

  if (!archive) {
    return "skip";
  }

  async function finish(
    status:
      | "verified"
      | "failed",

    bytes: number
  ) {
    return db.runTransaction(
      async tx => {
        const row =
          await tx.get(ref);

        if (
          row.get("status") !==
            "running" ||

          row.get("lease") !== lease ||

          archiveId(
            row.get("archive")
          ) !== id
        ) {
          return "superseded";
        }

        if (
          status === "verified" &&

          row.get("until") <=
            Date.now()
        ) {
          throw Error(
            "Migration expired"
          );
        }

        tx.update(
          ref,

          {
            status,

            bytes,

            lease: null,

            until: null,

            finished:
              Date.now()
          }
        );

        return status;
      }
    );
  }

  try {
    const files =
      await readDemoPackage(
        db,

        archive.job,

        archive.scope,

        archive.receipt
      );

    const result =
      await archivePackage(
        db,

        archive,

        files
      );

    return await finish(
      "verified",

      result.bytes
    );
  } catch {
    return finish(
      "failed",

      0
    );
  }
}
