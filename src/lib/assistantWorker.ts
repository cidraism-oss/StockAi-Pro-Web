import "server-only";

import {
  createHash
} from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

import type {
  Handlers
} from "./coreTasks";

import {
  inspectWebsite
} from "./sourceInspection";

import {
  apiPath,
  brainPath,
  demoSource
} from "./demoAssistant";

export function assistantHandler(
  db: Firestore,
  id: string,
  token: string
): NonNullable<Handlers["assistant"]> {
  return async ({
    build,
    operation,
    receipts,
    signal
  }) => {
    const scope = build.scope;

    const stop = (reason: string) => ({
      ok: false,
      reason,
      retryable: false
    } as const);

    if (
      !token ||
      build.engine !== "website" ||
      scope?.delivery !== "demo" ||
      scope.quoteId !== id ||
      scope.assistant !== true ||
      scope.voice !== true ||
      operation !== id + ":assistant" ||
      !receipts.generate
    ) {
      return stop(
        "Website demo scope required"
      );
    }

    signal.throwIfAborted();

    const job = db.collection(
      "coreBuildJobs"
    ).doc(id);

    const design = job.collection(
      "artifacts"
    ).doc(
      "architecture-v1"
    );

    const [
      current,
      plan
    ] = await db.getAll(
      job,
      design
    );

    const screens =
      plan.get("design.screens");

    if (
      current.get("token") !== token ||

      current.get("status") !==
        "running" ||

      current.get("active.stage") !==
        "assistant" ||

      plan.get("owner") !==
        scope.owner ||

      plan.get("project") !==
        scope.project ||

      plan.get("mode") !==
        scope.mode ||

      plan.get("quoteId") !== id ||

      receipts.design !==
        "architecture-v1-" +
        plan.get("digest") ||

      !Array.isArray(screens) ||

      screens.some(
        s => s?.role !== "visitor"
      )
    ) {
      return stop(
        "Review public assistant scope"
      );
    }

    const checked =
      await inspectWebsite(
        db,
        id
      );

    signal.throwIfAborted();

    if (
      !checked.files ||
      checked.receipt !== receipts.generate
    ) {
      return stop(
        "Review source inspection findings"
      );
    }

    for (const path of [
      brainPath,
      apiPath
    ]) {
      if (
        checked.files.get(path) !==
          demoSource(path, screens)
      ) {
        return stop(
          "Review assistant source version"
        );
      }
    }

    const digest =
      createHash("sha256")
        .update(
          JSON.stringify([
            id,
            receipts.design,
            checked.receipt
          ])
        )
        .digest("hex");

    return {
      ok: true,

      receipt:
        "demo-directory-v1-" +
        digest
    };
  };
}
