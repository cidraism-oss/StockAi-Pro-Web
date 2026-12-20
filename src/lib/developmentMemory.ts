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

    ![
      "test",

      "live"
    ].includes(scope.mode)
  ) {
    throw Error(
      "Invalid scope"
    );
  }

  const key =
    createHash("sha256")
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

// Confirm that the original declaration,
// current rights record and accepted
// agreement all permit shared learning.

function consent(
  id: string,

  scope: Scope,

  agreement: DocumentSnapshot,

  rights: DocumentSnapshot,

  original: DocumentSnapshot
) {
  const version =
    agreement.get(
      "terms.version"
    );

  const fingerprint =
    agreement.get(
      "fingerprint"
    );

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

    agreement.get(
      "receipt.project"
    ) !== scope.project ||

    agreement.get(
      "terms.engine"
    ) !== "website" ||

    agreement.get(
      "paymentStatus"
    ) !== (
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
    document =>
      document.exists &&

      document.get("owner") ===
        scope.owner &&

      document.get("version") ===
        version &&

      document.get("fingerprint") ===
        fingerprint &&

      document.get("at") ===
        declared &&

      document.get("kind") ===
        "standard" &&

      document.get("state") ===
        "cleared" &&

      document.get("share") ===
        true &&

      document.get("fee") ===
        0
  );

  const agreementValid = [
    "terms",

    "receipt"
  ].every(
    key =>
      agreement.get(
        key + ".id"
      ) === id &&

      agreement.get(
        key + ".version"
      ) === version &&

      agreement.get(
        key + ".mode"
      ) === scope.mode &&

      agreement.get(
        key + ".rights.kind"
      ) === "standard" &&

      agreement.get(
        key + ".rights.share"
      ) === true &&

      agreement.get(
        key + ".rights.declaredAt"
      ) === declared &&

      agreement.get(
        key + ".rights.fee"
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

  // Retain private progress history
  // throughout the development process.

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
      number =>
        repair.collection(
          "attempts"
        ).doc(
          String(number)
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
      document =>
        document.exists &&

        document.get("base") ===
          receipts.generate
    );

  // Convert technical repair details
  // into restricted learning categories.
  // Raw customer source and descriptions
  // are excluded from shared learning.

  const issues = rows.map(
    document => {
      const value = String(
        document.get("issue") ?? ""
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

  // Verify the complete technical history
  // before allowing a learning contribution.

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
      "checked-v1-" +
      digest &&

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
        module: {
          id: string;
        }
      ) =>
        typeof module?.id ===
          "string" &&

        Object.hasOwn(
          modules,

          module.id
        )
    );

  const features: string[] =
    verified

      ? design.modules
          .map(
            (
              module: {
                id: string;
              }
            ) => module.id
          )
          .sort()

      : [];

  let packaged = false;

  let shared = false;

  // Shared specialist learning is permitted
  // only after verified packaging.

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

    // Prevent duplicate learning when
    // an operation is repeated.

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

  // Store technical outcomes within
  // the authorised project workspace.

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
// outcomes for an authorised workspace.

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
      document =>
        document.get("checked") ===
          true &&

        document.get("packaged") ===
          true
    )

    .map(
      document => ({
        pages:
          document.get("pages"),

        files:
          document.get("files"),

        features:
          document.get("features"),

        repairs:
          document.get("repairs"),

        issues:
          document.get("issues")
      })
    );
}
