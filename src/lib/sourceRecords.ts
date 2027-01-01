import "server-only";

import {
  isDeepStrictEqual
} from "node:util";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  digest as hash,
  fingerprint
} from "./knowledgePrivacy";

import {
  websiteSourcePlan
} from "./sourcePlan";

export const shield = Object.freeze({
  version: "website-demo-v2",

  count: 512,

  fileBytes: 200000,

  totalBytes: 8000000
});

export async function readSources(
  db: Firestore,
  tx: Transaction,
  id: string
) {
  const job = db
    .collection("coreBuildJobs")
    .doc(id);

  const artifacts =
    job.collection("artifacts");

  const manifest =
    artifacts.doc("source-v1");

  const [
    j,
    m,
    t,
    a
  ] = await tx.getAll(
    job,

    manifest,

    job.collection("tasks")
      .doc("generate"),

    artifacts.doc("architecture-v1")
  );

  const receipt = t.get("receipt");

  const scope = j.get("scope");

  const design = a.get("design");

  const key = m.get("key");

  const digest = a.get("digest");

  if (
    !scope ||
    scope.quoteId !== id ||
    scope.delivery !== "demo" ||

    j.get("engine") !== "website" ||

    design?.engine !== "website" ||
    design.needsReview ||

    !Array.isArray(design.modules) ||

    a.get("owner") !== scope.owner ||

    a.get("project") !== scope.project ||

    a.get("mode") !== scope.mode ||

    a.get("quoteId") !== id ||

    a.get("operation") !==
      id + ":design" ||

    !fingerprint(digest) ||

    digest !== m.get("digest") ||

    j.get(
      "workflow.receipts.design"
    ) !==
      "architecture-v1-" + digest ||

    t.get("status") !== "completed" ||

    t.get("operation") !==
      id + ":generate" ||

    receipt !== j.get(
      "workflow.receipts.generate"
    ) ||

    !fingerprint(key)
  ) {
    throw Error(
      "Unverified website generation"
    );
  }

  const moduleIds = design.modules.map(
    (
      item: {
        id: string;
      }
    ) => item.id
  );

  const plan = websiteSourcePlan(
    {
      owner: scope.owner,

      project: scope.project,

      mode: scope.mode,

      delivery: "demo",

      approvedIds: moduleIds
    },
    {
      moduleIds,

      pages: design.screens,

      needsReview:
        design.needsReview
    }
  );

  const paths = plan.files.map(
    f => f.path
  );

  if (
    !paths.length ||

    paths.length > shield.count ||

    new Set(paths).size !==
      paths.length ||

    m.get("total") !==
      paths.length ||

    m.get("completed") !==
      paths.length ||

    !isDeepStrictEqual(
      m.get("plan"),
      plan
    )
  ) {
    throw Error(
      "Manifest mismatch"
    );
  }

  const files =
    new Map<string, string>();

  const hashes: string[] = [];

  let bytes = 0;

  for (
    let i = 0;
    i < paths.length;
    i += 24
  ) {
    const refs = paths
      .slice(i, i + 24)
      .map(p =>
        manifest
          .collection("files")
          .doc(hash(p))
      );

    const records =
      await tx.getAll(...refs);

    for (const record of records) {
      const path =
        paths[hashes.length];

      const source =
        record.get("source");

      if (
        record.get("path") !== path ||

        record.get("status") !==
          "complete" ||

        record.get("fingerprint") !==
          hash([
            key,
            hashes.length,
            hashes
          ]) ||

        typeof source !== "string" ||

        Buffer.byteLength(source) >
          shield.fileBytes ||

        record.get("digest") !==
          hash(source)
      ) {
        throw Error(
          "Invalid source " + path
        );
      }

      bytes += Buffer.byteLength(
        source
      );

      if (bytes > shield.totalBytes) {
        throw Error(
          "Source exceeds inspection limit"
        );
      }

      files.set(
        path,
        source
      );

      hashes.push(
        hash(source)
      );
    }
  }

  if (
    files.size !== paths.length ||

    receipt !==
      "source-v1-" +
        hash([key, hashes])
  ) {
    throw Error(
      "Receipt mismatch"
    );
  }

  return {
    files,

    receipt,

    reportRef:
      artifacts.doc("inspection-v1")
  };
}
