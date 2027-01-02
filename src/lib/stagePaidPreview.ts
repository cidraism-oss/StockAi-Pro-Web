import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  buildAccess
} from "../../workers/paidBuildAccess.mjs";

import {
  previewPackage,
  reviewId
} from "../../workers/paidPreviewPackage.mjs";

import {
  productionAccess,
  verifiedRelease
} from "./productionAccess";

import {
  inspect
} from "./buildGuard";

import {
  fingerprint
} from "./knowledgePrivacy";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   PAID REVISION PREVIEW STAGING
   ========================================== */

export async function stagePaidPreview(
  db: Firestore,

  key: string,

  action:
    | "clean"
    | "approve"
    | "reject",

  actor: string,

  expected: string | null
) {
  if (
    !fingerprint(key) ||

    !actor
  ) {
    throw Error();
  }

  return db.runTransaction(
    async tx => {
      /* ====================================
         LOAD TESTED WEBSITE CANDIDATE
         ==================================== */

      const ref = db.doc(
        "paidRevisionCandidates/" +
        key
      );

      const row =
        await tx.get(ref);

      const c =
        row.data();

      if (
        !c ||

        c.key !== key
      ) {
        throw Error();
      }

      const audit = db.doc(
        "paidRevisionDecisions/" +
        key
      );

      const now =
        Date.now();

      const queue = db.doc(
        "revisionPlanningQueue/" +
        key
      );

      /* ====================================
         AUTOMATIC CLEAN BUILD APPROVAL
         ==================================== */

      if (action === "clean") {
        if (
          c.state !== "checks_passed" ||

          expected !== null
        ) {
          throw Error();
        }

      /* ====================================
         OWNER REPAIR APPROVAL
         ==================================== */

      } else {
        if (
          actor !==
            process.env.STOCKAI_OWNER_UID ||

          c.state !== "repair_review" ||

          !fingerprint(expected) ||

          reviewId(c) !== expected
        ) {
          throw Error();
        }

        /* ==================================
           REJECT PROPOSED AUTOMATIC REPAIR
           ================================== */

        if (action === "reject") {
          tx.create(
            audit,

            {
              key,

              actor,

              expected,

              action,

              at:
                now
            }
          );

          tx.update(
            ref,

            {
              state:
                "review",

              reason:
                "repair_rejected"
            }
          );

          tx.update(
            queue,

            {
              state:
                "review",

              reason:
                "repair_rejected"
            }
          );

          return "rejected";
        }
      }

      /* ====================================
         REVALIDATE ALL BUILD AUTHORITIES
         ==================================== */

      const files =
        await buildAccess(
          db,

          tx,

          row,

          {
            productionAccess,

            verifiedRelease,

            inspect
          }
        );

      const plan = await tx.get(
        db.doc(
          "paidRevisionPlans/" +
          key
        )
      );

      /* ====================================
         RECONSTRUCT VERIFIED PREVIEW SOURCE
         ==================================== */

      const {
        manifest,

        parts
      } = previewPackage(
        c,

        files,

        plan.get("targets"),

        expected
      );

      const output = db.doc(
        "paidRevisionPreviewPackages/" +
        key
      );

      /* ====================================
         CREATE ISOLATED PREVIEW PACKAGE
         ==================================== */

      tx.create(
        output,

        {
          ...manifest,

          key,

          owner:
            c.owner,

          project:
            c.project,

          review:
            c.review,

          productionDigest:
            c.productionDigest,

          originalDigest:
            c.digest,

          planDigest:
            c.planDigest,

          draftDigest:
            c.draftDigest,

          image:
            c.image,

          checkedAt:
            c.checkedAt,

          createdAt:
            now,

          state:
            "pending_preview",

          executionAuthorised:
            false,

          deploymentAuthorised:
            false
        }
      );

      /* ====================================
         STORE PREVIEW SOURCE CHUNKS
         ==================================== */

      parts.forEach(
        (data, i) =>
          tx.create(
            output
              .collection("chunks")
              .doc(String(i)),

            {
              data
            }
          )
      );

      /* ====================================
         CREATE PERMANENT DECISION RECORD
         ==================================== */

      tx.create(
        audit,

        {
          key,

          actor,

          expected,

          action,

          at:
            now,

          previewDigest:
            manifest.digest
        }
      );

      /* ====================================
         MARK BUILD CANDIDATE AS STAGED
         ==================================== */

      tx.update(
        ref,

        {
          state:
            "preview_staged",

          previewDigest:
            manifest.digest,

          ...(
            action === "approve"

              ? {
                  "repair.approved":
                    true
                }

              : {}
          )
        }
      );

      /* ====================================
         UPDATE DEVELOPMENT QUEUE
         ==================================== */

      tx.update(
        queue,

        {
          state:
            "preview_staged",

          previewDigest:
            manifest.digest
        }
      );

      return "staged";
    }
  );
}
