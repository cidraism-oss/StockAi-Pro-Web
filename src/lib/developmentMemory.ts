import "server-only";

import {
  createHash
} from "node:crypto";

import type {
  Firestore,
  Transaction,
  DocumentSnapshot
} from "firebase-admin/firestore";

import {
  modules
} from "./databaseSchema";

import {
  learn
} from "./specialists";

import {
  recordSector
} from "./sectorMemory";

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
  scope: Scope
) {
  if (
    !scope.owner ||

    !scope.project ||

    !["test", "live"].includes(
      scope.mode
    )
  ) {
    throw Error(
      "Invalid scope"
    );
  }

  const key = createHash("sha256")
    .update(
      JSON.stringify([
        scope.owner,

        scope.project,

        scope.mode
      ])
    )
    .digest("hex");

  return db
    .collection(
      "coreNeuralProjects"
    )
    .doc(key)
    .collection(
      "outcomes"
    );
}

// Verify the original declaration,
// current rights and accepted agreement.

function consent(
  id: string,
  scope: Scope,
  agreement: DocumentSnapshot,
  rights: DocumentSnapshot,
  original: DocumentSnapshot
) {
  const version =
    agreement.get("terms.version");

  const fingerprint =
    agreement.get("fingerprint");

  const declared =
    original.get("at");

  if (
    !Number.isSafeInteger(version) ||

    typeof fingerprint !== "string" ||

    !fingerprint ||

    !Number.isSafeInteger(declared) ||

    declared <= 0 ||

    agreement.get("owner") !==
      scope.owner ||

    agreement.get("receipt.project") !==
      scope.project ||

    agreement.get("terms.engine") !==
      "website" ||

    agreement.get("paymentStatus") !==
      (
        scope.mode === "test"
          ? "test_only"
          : "verified"
      )
  ) {
    return false;
  }

  const declarationsValid = [
    original,
    rights
  ].every(
    d =>
      d.exists &&

      d.get("owner") ===
        scope.owner &&

      d.get("version") ===
        version &&

      d.get("fingerprint") ===
        fingerprint &&

      d.get("at") ===
        declared &&

      d.get("kind") ===
        "standard" &&

      d.get("state") ===
        "cleared" &&

      d.get("share") ===
        true &&

      d.get("fee") === 0
  );

  const agreementValid = [
    "terms",
    "receipt"
  ].every(
    k =>
      agreement.get(
        k + ".id"
      ) === id &&

      agreement.get(
        k + ".version"
      ) === version &&

      agreement.get(
        k + ".mode"
      ) === scope.mode &&

      agreement.get(
        k + ".rights.kind"
      ) === "standard" &&

      agreement.get(
        k + ".rights.share"
      ) === true &&

      agreement.get(
        k + ".rights.declaredAt"
      ) === declared &&

      agreement.get(
        k + ".rights.fee"
      ) === 0
  );

  return (
    declarationsValid &&
    agreementValid
  );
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

  const job = db.collection(
    "coreBuildJobs"
  ).doc(id);

  const target = history(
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

    version: 2,

    shared: false
  };

  // Preserve individual project history.

  if (
    stage !== "tests" &&
    stage !== "packageDemo"
  ) {
    tx.set(
      target,
      event
    );

    return;
  }

  const artifacts =
    job.collection(
      "artifacts"
    );

  const repair =
    artifacts.doc(
      "repair-v1"
    );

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

    ...[
      1,
      2,
      3
    ].map(
      n =>
        repair.collection(
          "attempts"
        ).doc(
          String(n)
        )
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
      d =>
        d.exists &&

        d.get("base") ===
          receipts.generate
    );

  // Convert technical issues into
  // restricted reusable categories.

  const issues = rows.map(
    d => {
      const value = String(
        d.get("issue") ?? ""
      );

      return (
        value.match(
          /^TS\d{3,6}\b/
        )?.[0] ??

        (
          /translation/i.test(value)
            ? "translations"

            : /import/i.test(value)
              ? "imports"

              : "other"
        )
      );
    }
  );

  // Verify the complete technical
  // history before shared learning.

  const verified =
    ok &&

    design?.engine === "website" &&

    design.needsReview === false &&

    arch.get("owner") ===
      scope.owner &&

    arch.get("project") ===
      scope.project &&

    arch.get("mode") ===
      scope.mode &&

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

    /^[a-f0-9]{64}$/.test(
      digest
    ) &&

    receipts.tests ===
      "checked-v1-" + digest &&

    Array.isArray(patches) &&

    patches.length === rows.length &&

    patches.every(
      (patch, index) =>
        patch === String(index + 1) &&

        rows[index].id === patch &&

        rows[index].get("status") ===
          "saved"
    ) &&

    Array.isArray(
      design.screens
    ) &&

    Array.isArray(
      design.modules
    ) &&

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

  const features: string[] =
    verified

      ? design.modules
          .map(
            (
              m: {
                id: string;
              }
            ) => m.id
          )
          .sort()

      : [];

  let packaged = false;

  let shared = false;

  // Share eligible technical experience
  // only after successful packaging.

  if (
    verified &&
    stage === "packageDemo"
  ) {
    const rights = db.collection(
      "coreRights"
    ).doc(id);

    const [
      release,
      agreement,
      current,
      original,
      prior
    ] = await tx.getAll(
      artifacts.doc(
        "package-v1"
      ),

      db.collection(
        "coreAgreements"
      ).doc(id),

      rights,

      rights.collection(
        "events"
      ).doc(
        "declaration"
      ),

      target
    );

    packaged =
      /^package-v1-[a-f0-9]{64}$/.test(
        receipts.packageDemo
      ) &&

      release.get("receipt") ===
        receipts.packageDemo &&

      release.get("base") ===
        receipts.generate &&

      release.get("digest") ===
        digest &&

      release.get("owner") ===
        scope.owner &&

      release.get("project") ===
        scope.project &&

      release.get("mode") ===
        scope.mode;

    // Prevent repeated learning
    // from the same operation.

    if (prior.exists) {
      return;
    }

    if (
      packaged &&

      arch.get(
        "learningRecorded"
      ) !== true &&

      arch.get(
        "learningBlocked"
      ) !== true &&

      consent(
        id,
        scope,
        agreement,
        current,
        original
      )
    ) {
      // Record sector experience only
      // when the approved design matches
      // the accepted interview version.

      if (
        design.version ===
          agreement.get("terms.version") &&

        design.fingerprint ===
          agreement.get("fingerprint")
      ) {
        await recordSector(
          db,

          tx,

          scope.mode,

          scope.owner,

          design.version,

          design.fingerprint,

          features,

          rows.length > 0
        );
      }

      // Retain existing specialist learning.

      learn(
        db,

        tx,

        scope.mode,

        features,

        issues
      );

      tx.update(
        arch.ref,

        {
          learningRecorded: true
        }
      );

      shared = true;
    }
  }

  // Store the outcome in the
  // authorised project workspace.

  tx.set(
    target,

    {
      ...event,

      issues,

      checked: verified,

      shared,

      ...(
        verified

          ? {
              pages:
                design.screens.length,

              files:
                source.get("total"),

              features,

              repairs:
                rows.length,

              packaged
            }

          : {}
      )
    }
  );
}

// Retrieve recent verified development
// outcomes for an authorised project.

export async function recentBuilds(
  db: Firestore,
  scope: Scope
) {
  const result = await history(
    db,
    scope
  )
    .orderBy(
      "at",
      "desc"
    )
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
