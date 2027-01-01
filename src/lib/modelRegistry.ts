import "server-only";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  binding,
  resolveService
} from "./infrastructureSecrets";

import {
  digest,
  fingerprint
} from "./knowledgePrivacy";

export const suite =
  "website-layout-v1";

export function owner(
  uid: string
) {
  if (
    !uid ||
    uid !== process.env.STOCKAI_OWNER_UID
  ) {
    throw Error(
      "Owner required"
    );
  }
}

export function configured() {
  const name =
    resolveService(
      "localAI"
    )?.WEBSITE_LOCAL_AI_MODEL;

  const key =
    binding("localAI");

  if (
    !name ||
    !key ||
    !/^[a-zA-Z0-9_.:-]{1,120}$/.test(
      name
    )
  ) {
    return null;
  }

  return {
    name,

    key,

    id: digest([
      suite,
      name,
      key
    ])
  };
}

export function modelRef(
  db: Firestore,
  id: string
) {
  if (!fingerprint(id)) {
    throw Error(
      "Invalid model"
    );
  }

  return db.doc(
    "websiteModels/" + id
  );
}

export async function manageModel(
  db: Firestore,

  uid: string,

  id: string,

  version: number,

  action:
    | "register"
    | "approve"
    | "retire"
) {
  owner(uid);

  const ref =
    modelRef(db, id);

  return db.runTransaction(
    async tx => {
      const row =
        await tx.get(ref);

      const m = configured();

      const at = Date.now();

      if (
        !Number.isSafeInteger(version) ||

        version < 0 ||

        (
          row.exists
            ? row.get("version")
            : 0
        ) !== version
      ) {
        throw Error(
          "Model changed"
        );
      }

      const next = version + 1;

      if (
        action === "register" &&
        !row.exists &&
        m?.id === id
      ) {
        tx.create(
          ref,
          {
            ...m,

            suite,

            version: next,

            status: "candidate",

            at
          }
        );
      } else if (
        action === "approve" &&

        m?.id === id &&

        row.get("status") ===
          "evaluated" &&

        row.get(
          "evaluation.passed"
        ) === true &&

        row.get(
          "evaluation.suite"
        ) === suite &&

        row.get(
          "evaluation.at"
        ) >= at - 86400000 &&

        row.get(
          "evaluation.at"
        ) <= at
      ) {
        tx.update(
          ref,
          {
            version: next,

            status: "approved",

            at
          }
        );
      } else if (
        action === "retire" &&

        row.exists &&

        row.get("status") !==
          "retired"
      ) {
        tx.update(
          ref,
          {
            version: next,

            status: "retired",

            at
          }
        );
      } else {
        throw Error(
          "Model transition denied"
        );
      }

      tx.create(
        ref.collection(
          "history"
        ).doc(
          String(next)
        ),

        {
          uid,

          action,

          at,

          version: next
        }
      );

      return next;
    }
  );
}

export async function activeModel(
  db: Firestore,
  tx: Transaction
) {
  const m = configured();

  if (!m) {
    return null;
  }

  const [
    cfg,
    row,
    check
  ] = await tx.getAll(
    db.doc(
      "settings/coreEngines"
    ),

    modelRef(db, m.id),

    db.doc(
      "websiteInfrastructureChecks/localAI"
    )
  );

  if (
    cfg.get("localAI") !== true ||

    row.get("status") !==
      "approved" ||

    row.get("key") !== m.key ||

    row.get(
      "evaluation.passed"
    ) !== true ||

    row.get(
      "evaluation.suite"
    ) !== suite ||

    check.get("passed") !== true ||

    check.get("key") !== m.key
  ) {
    return null;
  }

  return {
    ...m,

    version:
      row.get("version") as number
  };
}
