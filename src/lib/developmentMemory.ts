import "server-only";

import {
  learn
} from "./specialists";

import {
  createHash
} from "node:crypto";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  modules
} from "./databaseSchema";

type Scope = {
  owner: string;
  project: string;
  mode: "test" | "live";
};

type Outcome = {
  stage: string;
  attempt: number;
  at: number;
  ok: boolean;
  receipts: Record<string, string>;
};

function history(
  db: Firestore,
  s: Scope
) {
  if (
    !s.owner ||
    !s.project ||
    !["test", "live"].includes(s.mode)
  ) {
    throw Error(
      "Invalid scope"
    );
  }

  const key =
    createHash("sha256")
      .update(
        JSON.stringify([
          s.owner,
          s.project,
          s.mode
        ])
      )
      .digest("hex");

  return db.collection(
    "coreNeuralProjects"
  )
    .doc(key)
    .collection("outcomes");
}

export async function remember(
  db: Firestore,
  tx: Transaction,
  id: string,
  scope: Scope,
  outcome: Outcome
) {
  const {
    stage,
    attempt,
    at,
    ok,
    receipts
  } = outcome;

  const ref =
    db.collection("coreBuildJobs")
      .doc(id);

  const target =
    history(
      db,
      scope
    ).doc(
      id +
      "-" +
      stage +
      "-" +
      attempt
    );

  const event = {
    stage,
    attempt,
    at,
    ok,
    version: 1,
    shared: false
  };

  if (
    ![
      "tests",
      "packageDemo"
    ].includes(stage)
  ) {
    tx.set(target, event);

    return;
  }

  const artifacts =
    ref.collection("artifacts");

  const repair =
    artifacts.doc("repair-v1");

  const [
    arch,
    source,
    report,
    ...attempts
  ] = await tx.getAll(
    artifacts.doc(
      "architecture-v1"
    ),

    artifacts.doc(
      "source-v1"
    ),

    repair,

    ...[1, 2, 3].map(
      n =>
        repair.collection("attempts")
          .doc(String(n))
    )
  );

  const design =
    arch.get("design");

  const digest =
    report.get("digest");

  const patches =
    report.get("patches");

  const rows =
    attempts.filter(
      a =>
        a.exists &&

        a.get("base") ===
          receipts.generate
    );

  const issues =
    rows.map(
      a => {
        const text = String(
          a.get("issue") ?? ""
        );

        return (
          text.match(
            /^TS\d{3,6}\b/
          )?.[0] ??

          (
            /translation/i.test(text)
              ? "translations"

              : /import/i.test(text)
                ? "imports"

                : "other"
          )
        );
      }
    );

  const verified =
    ok &&

    design?.engine === "website" &&

    design.needsReview === false &&

    arch.get("owner") === scope.owner &&

    arch.get("project") === scope.project &&

    arch.get("mode") === scope.mode &&

    arch.get("quoteId") === id &&

    receipts.design ===
      "architecture-v1-" +
      arch.get("digest") &&

    source.get("digest") ===
      arch.get("digest") &&

    Number.isSafeInteger(
      source.get("total")
    ) &&

    source.get("total") > 0 &&

    source.get("completed") ===
      source.get("total") &&

    /^source-v1-[a-f0-9]{64}$/.test(
      receipts.generate
    ) &&

    report.get("base") ===
      receipts.generate &&

    report.get("status") ===
      "checked" &&

    /^[a-f0-9]{64}$/.test(digest) &&

    receipts.tests ===
      "checked-v1-" + digest &&

    Array.isArray(patches) &&

    patches.length === rows.length &&

    patches.every(
      (p, i) =>
        p === String(i + 1) &&

        rows[i].id === p &&

        rows[i].get("status") ===
          "saved"
    ) &&

    Array.isArray(design.screens) &&

    Array.isArray(design.modules) &&

    design.modules.every(
      (
        m: {
          id: string;
        }
      ) =>
        typeof m?.id === "string" &&

        Object.hasOwn(
          modules,
          m.id
        )
    );

  const agreement =
    await tx.get(
      db.collection("coreAgreements")
        .doc(id)
    );

  const allowed =
    agreement.get("owner") === scope.owner &&

    agreement.get("receipt.project") ===
      scope.project &&

    agreement.get("terms.id") === id &&

    agreement.get("terms.mode") ===
      scope.mode &&

    agreement.get("terms.rights.kind") ===
      "standard" &&

    agreement.get("terms.rights.share") ===
      true;

  if (
    allowed &&

    verified &&

    stage === "tests" &&

    !arch.get("learningRecorded") &&

    arch.get("learningBlocked") !== true
  ) {
    learn(
      db,

      tx,

      scope.mode,

      design.modules.map(
        (m: { id: string }) =>
          m.id
      ),

      issues
    );

    tx.update(
      arch.ref,

      {
        learningRecorded: true
      }
    );
  }

  tx.set(
    target,

    {
      ...event,

      issues,

      checked: verified,

      ...(
        verified

          ? {
              pages:
                design.screens.length,

              files:
                source.get("total"),

              features:
                design.modules
                  .map(
                    (
                      m: {
                        id: string;
                      }
                    ) => m.id
                  )
                  .sort(),

              repairs:
                rows.length,

              packaged:
                stage === "packageDemo"
            }

          : {}
      )
    }
  );
}

export async function recentBuilds(
  db: Firestore,
  scope: Scope
) {
  const result =
    await history(db, scope)
      .orderBy("at", "desc")
      .limit(60)
      .get();

  return result.docs
    .filter(
      d =>
        d.get("checked") === true &&

        d.get("packaged") === true
    )
    .map(
      d => ({
        pages:
          d.get("pages"),

        files:
          d.get("files"),

        features:
          d.get("features"),

        repairs:
          d.get("repairs"),

        issues:
          d.get("issues")
      })
    );
}
