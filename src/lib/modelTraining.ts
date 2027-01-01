import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  claimTraining,
  finishTraining
} from "./trainingJobs";

import {
  resolveService
} from "./infrastructureSecrets";

import {
  configured
} from "./modelRegistry";

import {
  fingerprint
} from "./knowledgePrivacy";

export async function runTraining(
  db: Firestore,
  id: string,
  stop: AbortSignal
) {
  stop.throwIfAborted();

  const v =
    resolveService("training");

  const m = configured();

  if (!v || !m) {
    throw Error(
      "Training unavailable"
    );
  }

  const job =
    await claimTraining(db, id);

  const ref = db.doc(
    "websiteTrainingJobs/" + id
  );

  const control =
    new AbortController();

  const signal = AbortSignal.any([
    stop,
    control.signal,
    AbortSignal.timeout(540000)
  ]);

  let timer:
    | ReturnType<typeof setTimeout>
    | undefined;

  async function watch() {
    try {
      const row = await ref.get();

      if (
        row.get("lease") !== job.lease ||
        row.get("status") !== "running" ||
        Date.now() >= job.until
      ) {
        control.abort();
      } else if (!signal.aborted) {
        timer = setTimeout(
          watch,
          10000
        );
      }
    } catch {
      control.abort();
    }
  }

  try {
    await watch();

    signal.throwIfAborted();

    if (m.id !== job.model) {
      throw Error(
        "Model changed"
      );
    }

    const url = new URL(
      v.WEBSITE_TRAINING_URL
    );

    url.pathname =
      url.pathname.replace(
        /\/+$/,
        ""
      ) + "/train";

    const res = await fetch(
      url,
      {
        method: "POST",

        signal,

        redirect: "error",

        cache: "no-store",

        headers: {
          Authorization:
            "Bearer " +
            v.WEBSITE_TRAINING_TOKEN,

          "Content-Type":
            "application/json",

          "Idempotency-Key": id
        },

        body: JSON.stringify({
          id,

          model: m.name,

          task:
            "layout-structure-v1",

          samples:
            job.samples
        })
      }
    );

    if (
      res.status !== 200 ||
      !res.body
    ) {
      await res.body?.cancel();

      throw Error(
        "Training failed"
      );
    }

    const reader =
      res.body.getReader();

    const chunks: Uint8Array[] = [];

    let size = 0;

    try {
      while (true) {
        const {
          done,
          value
        } = await reader.read();

        if (done) break;

        size += value.length;

        if (size > 4096) {
          await reader.cancel();

          throw Error(
            "Oversized receipt"
          );
        }

        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }

    const data = JSON.parse(
      Buffer.concat(
        chunks
      ).toString("utf8")
    );

    if (
      data.id !== id ||

      data.model !== m.name ||

      !fingerprint(data.artifact)
    ) {
      throw Error(
        "Invalid training receipt"
      );
    }

    signal.throwIfAborted();

    await finishTraining(
      db,
      id,
      job.lease,
      data.artifact
    );

    return "review";
  } catch {
    await finishTraining(
      db,
      id,
      job.lease,
      null
    ).catch(() => {});

    throw Error(
      "Training incomplete"
    );
  } finally {
    control.abort();

    clearTimeout(timer);
  }
}
