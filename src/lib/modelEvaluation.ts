import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  configured,
  modelRef,
  owner,
  suite
} from "./modelRegistry";

import {
  privateFile
} from "./localAIProvider";

import {
  inspectSources
} from "./sourceInspection";

import {
  digest
} from "./knowledgePrivacy";

import type {
  IsolatedCheck
} from "./repairWorker";

type Fixture = {
  input: string;

  files:
    ReadonlyMap<string, string>;
};

export async function evaluateModel(
  db: Firestore,

  uid: string,

  id: string,

  fixtures: Fixture[],

  check: IsolatedCheck,

  signal: AbortSignal
) {
  owner(uid);

  const ref =
    modelRef(db, id);

  const row =
    await ref.get();

  const version =
    row.get("version");

  if (
    configured()?.id !== id ||

    ![
      "candidate",
      "evaluated"
    ].includes(
      row.get("status")
    ) ||

    fixtures.length < 10 ||

    fixtures.length > 30 ||

    new Set(
      fixtures.map(
        f =>
          digest(
            JSON.parse(f.input)
          )
      )
    ).size !== fixtures.length
  ) {
    throw Error(
      "Invalid evaluation"
    );
  }

  let successes = 0;

  let attempts = 0;

  let blocked = false;

  for (const f of fixtures) {
    signal.throwIfAborted();

    const latest =
      await ref.get();

    if (
      latest.get("version") !==
        version ||

      configured()?.id !== id
    ) {
      throw Error(
        "Model changed"
      );
    }

    const path =
      JSON.parse(
        f.input
      ).file.path;

    if (
      !f.files.has(path) ||

      inspectSources(
        f.files
      ).length
    ) {
      throw Error(
        "Invalid baseline"
      );
    }

    const result =
      await privateFile(
        db,
        id,
        f.input,
        signal
      );

    attempts++;

    if (result.kind === "stop") {
      blocked = true;

      break;
    }

    if (result.kind === "miss") {
      continue;
    }

    const files =
      new Map(f.files);

    files.set(
      path,

      (
        result.value.value as {
          source: string;
        }
      ).source
    );

    const findings =
      inspectSources(files);

    if (
      findings.some(
        s =>
          s.includes(
            "Shield network"
          )
      )
    ) {
      blocked = true;

      break;
    }

    if (findings.length) {
      continue;
    }

    const key = digest([
      suite,
      id,
      [...files]
    ]);

    const tested = await check({
      digest: key,

      files,

      signal
    });

    if (
      tested.digest !== key
    ) {
      throw Error(
        "Unverified evaluation"
      );
    }

    if (
      tested.passed === true &&

      tested.errors.length === 0
    ) {
      successes++;
    }
  }

  signal.throwIfAborted();

  const evaluation = {
    suite,

    attempts,

    successes,

    blocked,

    total: fixtures.length,

    at: Date.now(),

    passed:
      !blocked &&
      successes === fixtures.length
  };

  return db.runTransaction(
    async tx => {
      const current =
        await tx.get(ref);

      signal.throwIfAborted();

      if (
        current.get("version") !==
          version ||

        configured()?.id !== id
      ) {
        throw Error(
          "Model changed"
        );
      }

      tx.update(
        ref,

        {
          evaluation,

          status:
            "evaluated",

          version:
            version + 1
        }
      );

      tx.create(
        ref.collection(
          "history"
        ).doc(
          String(version + 1)
        ),

        {
          action:
            "evaluate",

          uid,

          evaluation
        }
      );

      return evaluation;
    }
  );
}
