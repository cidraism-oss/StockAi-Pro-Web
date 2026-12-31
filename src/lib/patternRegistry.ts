import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  digest,
  fingerprint,
  scopeKey,
  sameScope,
  type Scope
} from "./knowledgePrivacy";

import { consent } from "./developmentMemory";

import {
  passed,
  reusable
} from "./componentEvaluation";

import { knowledgeRef } from "./codeKnowledge";
import { reviewComponent } from "./codeLearning";
import { styleProfile } from "./styleProfiles";

/* ==========================================
   STOCKAI-CORE DEVELOPMENT PATTERN REGISTRY
   ========================================== */

const eligible = (p: string) =>
  /^src\/(?:app|components)\/[a-zA-Z0-9_/-]+\.tsx$/.test(p);

/* CREATE PROJECT-SPECIFIC PATTERN POINTER */

function pointer(
  db: Firestore,
  scope: Scope,
  path: string,
  input: string
) {
  return db
    .collection("coreProjectUsage")
    .doc(scopeKey(scope))
    .collection("patternIndex")
    .doc(
      digest([path, input])
    );
}

/* ==========================================
   INSPECT DEVELOPMENT PATTERN
   ========================================== */

export async function inspectPattern(
  db: Firestore,
  id: string,
  path: string
) {
  if (
    !/^[A-Za-z0-9-]{1,100}$/.test(id) ||
    !eligible(path)
  ) {
    throw Error("Invalid pattern");
  }

  const job =
    db.collection("coreBuildJobs").doc(id);

  const artifacts =
    job.collection("artifacts");

  const rights =
    db.collection("coreRights").doc(id);

  const [
    j,
    file,
    arch,
    repair,
    agreement,
    current,
    original
  ] = await db.getAll(
    job,

    artifacts
      .doc("source-v1")
      .collection("files")
      .doc(digest(path)),

    artifacts.doc("architecture-v1"),

    artifacts.doc("repair-v1"),

    db.collection("coreAgreements").doc(id),

    rights,

    rights.collection("events")
      .doc("declaration")
  );

  const scope: Scope = {
    owner: j.get("scope.owner"),
    project: j.get("scope.project"),
    mode: j.get("scope.mode")
  };

  const key =
    file.get("fingerprint");

  const input =
    file.get("patternInput");

  const source = reusable(
    file.data(),
    path,
    key
  );

  /* VERIFY ORIGINAL DEVELOPMENT EVIDENCE */

  if (
    !source ||
    !fingerprint(input) ||

    !passed(
      scope,
      j.data(),
      repair.get("patches")
    ) ||

    arch.get("learningBlocked") === true ||

    arch.get("learningRecorded") !== true ||

    !consent(
      id,
      scope,
      agreement,
      current,
      original
    )
  ) {
    throw Error("Ineligible pattern");
  }

  const approval = await knowledgeRef(
    db,
    scope,
    path,
    key
  ).get();

  return {
    scope,
    key,
    input,
    source,

    profile:
      styleProfile(source),

    hash:
      digest(source),

    approved:
      approval.get("approved") === true &&
      approval.get("job") === id &&
      approval.get("expires") > Date.now()
  };
}

/* ==========================================
   APPROVE OR REVOKE DEVELOPMENT PATTERN
   ========================================== */

export async function decidePattern(
  db: Firestore,
  actor: string,
  id: string,
  path: string,
  hash: string,
  approve: boolean
) {
  const p = await inspectPattern(
    db,
    id,
    path
  );

  if (p.hash !== hash) {
    throw Error("Source changed");
  }

  await reviewComponent(
    db,
    actor,
    p.scope,
    id,
    path,
    p.key,
    approve
  );

  if (approve) {
    await pointer(
      db,
      p.scope,
      path,
      p.input
    ).set({
      job: id,
      key: p.key,
      hash,
      profile: p.profile,
      at: Date.now()
    });
  }
}

/* ==========================================
   AUTOMATIC APPROVED PATTERN RETRIEVAL
   ========================================== */

export async function findPattern(
  db: Firestore,
  scope: Scope,
  path: string,
  input: string
) {
  if (
    !eligible(path) ||
    !fingerprint(input)
  ) {
    return null;
  }

  const index = await pointer(
    db,
    scope,
    path,
    input
  ).get();

  if (!index.exists) {
    return null;
  }

  const id = index.get("job");

  if (
    typeof id !== "string" ||
    !/^[A-Za-z0-9-]{1,100}$/.test(id)
  ) {
    return null;
  }

  const job =
    db.collection("coreBuildJobs").doc(id);

  const rights =
    db.collection("coreRights").doc(id);

  const artifacts =
    job.collection("artifacts");

  const approval = knowledgeRef(
    db,
    scope,
    path,
    index.get("key")
  );

  return db.runTransaction(
    async tx => {
      const [
        j,
        file,
        arch,
        repair,
        agreement,
        current,
        original,
        a,
        latest
      ] = await tx.getAll(
        job,

        artifacts
          .doc("source-v1")
          .collection("files")
          .doc(digest(path)),

        artifacts.doc("architecture-v1"),

        artifacts.doc("repair-v1"),

        db.collection("coreAgreements").doc(id),

        rights,

        rights.collection("events")
          .doc("declaration"),

        approval,

        index.ref
      );

      /* REVALIDATE ALL COMPONENT PERMISSIONS */

      if (
        !latest.updateTime?.isEqual(
          index.updateTime!
        ) ||

        !sameScope(scope, a.data()) ||

        a.get("approved") !== true ||

        a.get("job") !== id ||

        a.get("version") !== 1 ||

        !Number.isSafeInteger(
          a.get("expires")
        ) ||

        a.get("expires") <= Date.now() ||

        a.get("path") !== path ||

        a.get("fingerprint") !==
          index.get("key") ||

        a.get("digest") !==
          index.get("hash") ||

        file.get("digest") !==
          index.get("hash") ||

        a.get("receipt") !==
          j.get("workflow.receipts.packageDemo") ||

        file.get("patternInput") !== input ||

        !passed(
          scope,
          j.data(),
          repair.get("patches")
        ) ||

        arch.get("learningBlocked") === true ||

        arch.get("learningRecorded") !== true ||

        !consent(
          id,
          scope,
          agreement,
          current,
          original
        )
      ) {
        return null;
      }

      return reusable(
        file.data(),
        path,
        index.get("key")
      );
    }
  );
}
