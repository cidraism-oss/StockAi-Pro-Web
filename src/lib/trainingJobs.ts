import "server-only";

import {
  randomUUID
} from "node:crypto";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  activeModel,
  owner
} from "./modelRegistry";

import {
  dataset,
  permission,
  type Selection
} from "./trainingDataset";

import {
  digest,
  fingerprint,
  scopeKey,
  type Scope
} from "./knowledgePrivacy";

import {
  infrastructure
} from "./infrastructure";

import {
  readiness
} from "./infrastructureChecks";

function ref(
  db: Firestore,
  id: string
) {
  if (!fingerprint(id)) {
    throw Error(
      "Invalid job"
    );
  }

  return db.doc(
    "websiteTrainingJobs/" + id
  );
}

async function allowed(
  db: Firestore,

  tx: Transaction,

  s: Scope,

  version: number
) {
  const [
    cfg,
    consent
  ] = await tx.getAll(
    db.doc(
      "settings/coreEngines"
    ),

    permission(db, s)
  );

  const state =
    infrastructure(
      cfg.data()
    );

  if (
    !state.enabled.training ||

    consent.get("allowed") !== true ||

    consent.get("version") !==
      version ||

    !(
      await readiness(
        db,
        tx,
        state
      )
    ).some(
      r =>
        r.service === "training" &&
        r.ready
    )
  ) {
    throw Error(
      "Training disabled"
    );
  }

  const model =
    await activeModel(
      db,
      tx
    );

  if (!model) {
    throw Error(
      "Approved model required"
    );
  }

  return model.id;
}

export async function queueTraining(
  db: Firestore,

  uid: string,

  s: Scope,

  items: Selection[]
) {
  owner(uid);

  const selected = items.map(
    ({
      path,
      key
    }) => ({
      path,
      key
    })
  );

  const data =
    await dataset(
      db,

      s,

      selected
    );

  const scope = {
    owner: s.owner,

    project: s.project,

    mode: s.mode
  };

  return db.runTransaction(
    async tx => {
      const model =
        await allowed(
          db,

          tx,

          scope,

          data.version
        );

      const id = digest([
        scopeKey(scope),

        model,

        data.hash
      ]);

      const job = ref(
        db,
        id
      );

      if (
        !(await tx.get(job)).exists
      ) {
        tx.create(
          job,

          {
            scope,

            model,

            selected,

            hash: data.hash,

            version: data.version,

            count: data.values.length,

            uid,

            status: "queued",

            at: Date.now()
          }
        );
      }

      return id;
    }
  );
}

export async function claimTraining(
  db: Firestore,

  id: string
) {
  const job = ref(
    db,
    id
  );

  const row =
    await job.get();

  if (
    row.get("status") !== "queued"
  ) {
    throw Error(
      "Job unavailable"
    );
  }

  const s: Scope =
    row.get("scope");

  const data =
    await dataset(
      db,

      s,

      row.get("selected")
    );

  const lease =
    randomUUID();

  return db.runTransaction(
    async tx => {
      const current =
        await tx.get(job);

      if (
        !current.updateTime?.isEqual(
          row.updateTime!
        ) ||

        current.get("hash") !==
          data.hash ||

        current.get("model") !==
          await allowed(
            db,
            tx,
            s,
            data.version
          )
      ) {
        throw Error(
          "Training changed"
        );
      }

      const until =
        Date.now() + 600000;

      tx.update(
        job,

        {
          status: "running",

          lease,

          until
        }
      );

      return {
        id,

        lease,

        until,

        model:
          row.get("model"),

        samples:
          data.values
      };
    }
  );
}

export async function finishTraining(
  db: Firestore,

  id: string,

  lease: string,

  artifact: string | null
) {
  const job =
    ref(db, id);

  if (
    artifact !== null &&
    !fingerprint(artifact)
  ) {
    throw Error(
      "Invalid artifact"
    );
  }

  return db.runTransaction(
    async tx => {
      const row =
        await tx.get(job);

      if (
        !lease ||

        row.get("status") !==
          "running" ||

        row.get("lease") !== lease
      ) {
        throw Error(
          "Lease changed"
        );
      }

      if (
        artifact !== null &&

        (
          row.get("until") <=
            Date.now() ||

          await allowed(
            db,

            tx,

            row.get("scope"),

            row.get("version")
          ) !== row.get("model")
        )
      ) {
        throw Error(
          "Training expired"
        );
      }

      tx.update(
        job,

        {
          status: artifact
            ? "review"
            : "failed",

          artifact,

          lease: null,

          finished: Date.now()
        }
      );
    }
  );
}

export async function cancelTraining(
  db: Firestore,

  uid: string,

  id: string
) {
  owner(uid);

  const job =
    ref(db, id);

  await db.runTransaction(
    async tx => {
      const current =
        await tx.get(job);

      if (
        ![
          "queued",
          "running"
        ].includes(
          current.get("status")
        )
      ) {
        throw Error(
          "Job closed"
        );
      }

      tx.update(
        job,

        {
          status:
            "cancelled",

          lease: null,

          cancelledBy: uid,

          finished:
            Date.now()
        }
      );
    }
  );
}
