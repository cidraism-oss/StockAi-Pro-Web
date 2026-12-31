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

import {
  passed,
  reusable
} from "./componentEvaluation";

/* ==========================================
   STOCKAI-CORE DEVELOPMENT KNOWLEDGE
   ========================================== */

/* CREATE PROJECT-SPECIFIC KNOWLEDGE KEY */

export function knowledgeRef(
  db: Firestore,
  s: Scope,
  path: string,
  key: string
) {
  if (
    !fingerprint(key) ||

    !/^src\/(?:app|components)\/[a-zA-Z0-9_/-]+\.tsx$/.test(
      path
    )
  ) {
    throw Error(
      "Unsupported knowledge key"
    );
  }

  return db
    .collection("coreProjectUsage")
    .doc(scopeKey(s))
    .collection("approvedComponents")
    .doc(
      digest([
        path,
        key
      ])
    );
}

/* ==========================================
   RETRIEVE PREVIOUSLY VALIDATED COMPONENT

   Trusted workers supply the authorised
   project scope.

   Retrieved code must undergo validation
   again before execution or publication.
   ========================================== */

export async function readComponent(
  db: Firestore,
  s: Scope,
  path: string,
  key: string
) {
  const ref =
    knowledgeRef(
      db,
      s,
      path,
      key
    );

  return db.runTransaction(
    async tx => {
      const a =
        (await tx.get(ref)).data();

      /* VERIFY KNOWLEDGE AUTHORISATION */

      if (
        !a ||
        !sameScope(s, a) ||
        a.approved !== true ||
        a.version !== 1 ||

        !Number.isSafeInteger(a.expires) ||
        a.expires <= Date.now() ||

        a.path !== path ||
        a.fingerprint !== key ||

        !/^[A-Za-z0-9-]{1,100}$/.test(a.job)
      ) {
        return null;
      }

      const job = db
        .collection("coreBuildJobs")
        .doc(a.job);

      const [
        j,
        arch,
        file,
        repair
      ] = await tx.getAll(
        job,

        job.collection("artifacts")
          .doc("architecture-v1"),

        job.collection("artifacts")
          .doc("source-v1")
          .collection("files")
          .doc(digest(path)),

        job.collection("artifacts")
          .doc("repair-v1")
      );

      /* VERIFY ORIGINAL DEVELOPMENT EVIDENCE */

      if (
        !passed(
          s,
          j.data(),
          repair.get("patches")
        ) ||

        arch.get("learningBlocked") === true ||

        arch.get("learningRecorded") !== true ||

        file.get("digest") !== a.digest ||

        j.get(
          "workflow.receipts.packageDemo"
        ) !== a.receipt
      ) {
        return null;
      }

      /* RETURN VERIFIED SOURCE COMPONENT */

      return reusable(
        file.data(),
        path,
        key
      );
    }
  );
}
