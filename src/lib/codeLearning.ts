import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  knowledgeRef
} from "./codeKnowledge";

import {
  passed,
  reusable
} from "./componentEvaluation";

import {
  digest,
  type Scope
} from "./knowledgePrivacy";

/* ==========================================
   STOCKAI-CORE CONTROLLED CODE LEARNING

   The calling service must derive the actor
   from a verified administrator identity.
   ========================================== */

export async function reviewComponent(
  db: Firestore,
  actor: string,
  s: Scope,
  jobId: string,
  path: string,
  key: string,
  approve: boolean
) {
  /* VERIFY SUPER ADMIN AUTHORISATION */

  if (
    !actor ||

    actor !== process.env.STOCKAI_OWNER_UID ||

    typeof approve !== "boolean" ||

    !/^[A-Za-z0-9-]{1,100}$/.test(jobId)
  ) {
    throw Error("Approval denied");
  }

  const ref = knowledgeRef(
    db,
    s,
    path,
    key
  );

  const job = db
    .collection("coreBuildJobs")
    .doc(jobId);

  const artifacts =
    job.collection("artifacts");

  const event =
    ref.collection("history").doc();

  return db.runTransaction(
    async tx => {
      const previous =
        await tx.get(ref);

      const at = Date.now();

      /* ====================================
         REVOKE PREVIOUSLY APPROVED KNOWLEDGE
         ==================================== */

      if (!approve) {
        if (
          previous.get("job") !== jobId
        ) {
          throw Error("Approval changed");
        }

        tx.update(ref, {
          approved: false,
          expires: at,
          actor,
          at
        });
      }

      /* ====================================
         APPROVE VALIDATED DEVELOPMENT CODE
         ==================================== */

      else {
        const [
          j,
          arch,
          file,
          repair
        ] = await tx.getAll(
          job,

          artifacts.doc(
            "architecture-v1"
          ),

          artifacts.doc(
            "source-v1"
          )
            .collection("files")
            .doc(digest(path)),

          job.collection("artifacts")
            .doc("repair-v1")
        );

        /* VERIFY SUCCESSFUL BUILD EVIDENCE */

        if (
          !passed(
            s,
            j.data(),
            repair.get("patches")
          ) ||

          arch.get("learningBlocked") === true ||

          arch.get("learningRecorded") !== true ||

          !reusable(
            file.data(),
            path,
            key
          )
        ) {
          throw Error(
            "Missing approval evidence"
          );
        }

        /* SAVE APPROVED KNOWLEDGE REFERENCE */

        tx.set(ref, {
          owner: s.owner,
          project: s.project,
          mode: s.mode,

          job: jobId,

          version: 1,

          path,

          fingerprint: key,

          digest:
            file.get("digest"),

          receipt:
            j.get("workflow.receipts.packageDemo"),

          approved: true,

          at,
          actor,

          expires:
            at + 30 * 86400000
        });
      }

      /* ====================================
         RECORD KNOWLEDGE MANAGEMENT HISTORY
         ==================================== */

      tx.create(event, {
        actor,
        at,
        job: jobId,
        approved: approve
      });

      return {
        approved: approve
      };
    }
  );
}
