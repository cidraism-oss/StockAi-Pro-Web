import "server-only";

import type {
  Firestore,
  Transaction,
  DocumentSnapshot
} from "firebase-admin/firestore";

import {
  binding
} from "./infrastructureSecrets";

import {
  reserve
} from "./workerLeases";

import type {
  WorkerKey
} from "./workerRegistry";

export async function dispatchWebsite(
  db: Firestore,

  tx: Transaction,

  key: WorkerKey,

  mode: "test" | "live",

  image: string,

  job: DocumentSnapshot,

  token: string
) {
  if (
    mode !== key.mode ||

    image !== key.image ||

    job.get(
      "scope.assistant"
    ) !== true ||

    job.get(
      "scope.voice"
    ) !== true
  ) {
    return false;
  }

  const attempts =
    job.get("attempts");

  const index =
    job.get("workflow.index") ?? 0;

  if (
    !Number.isSafeInteger(attempts) ||

    attempts < 0 ||

    !Number.isSafeInteger(
      attempts + 1
    ) ||

    !Number.isInteger(index) ||

    index < 0 ||

    index >= (
      job.get("finance")
        ? 9
        : 8
    ) ||

    (
      job.get("workflow") &&

      job.get(
        "workflow.version"
      ) !== 1
    )
  ) {
    return false;
  }

  const [
    flags,
    check,
    current
  ] = await tx.getAll(
    db.doc(
      "settings/coreEngines"
    ),

    db.doc(
      "websiteInfrastructureChecks/workers"
    ),

    job.ref
  );

  if (
    !job.updateTime ||

    !current.updateTime?.isEqual(
      job.updateTime
    )
  ) {
    return false;
  }

  const expected =
    binding("workers");

  if (
    !expected ||

    flags.get("core") !== true ||

    flags.get("website") !== true ||

    flags.get(
      "websiteWorkerPool"
    ) !== true ||

    check.get("passed") !== true ||

    check.get("key") !== expected
  ) {
    return false;
  }

  if (
    !await reserve(
      db,
      tx,
      key,
      job,
      token
    )
  ) {
    return false;
  }

  tx.update(
    job.ref,

    {
      status: "running",

      token,

      workerId: key.id,

      updated: Date.now(),

      stage: "Starting",

      attempts: attempts + 1,

      retryable: false,

      workflow:
        job.get("workflow") ?? {
          version: 1,

          index: 0,

          receipts: {}
        }
    }
  );

  return true;
}
