import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  access,
  hash
} from "./previewAccess.mjs";

import {
  verifySource
} from "./releaseSource.mjs";

/* ==========================================
   STOCKAI CORE
   PRODUCTION WEBSITE RELEASE PREPARATION
   ========================================== */

export async function prepareWebsiteRelease(
  db: Firestore,
  id: string
) {
  /* VERIFY CUSTOMER REVIEW IDENTIFIER */

  if (
    !/^[a-f0-9]{64}$/.test(id)
  ) {
    return "skipped";
  }

  const review = db.doc(
    "coreWebsiteReviews/" + id
  );

  const release = db.doc(
    "coreWebsiteReleases/" + id
  );

  const task = db.doc(
    "coreWebsitePublishQueue/" + id
  );

  /* ========================================
     TRANSACTIONAL RELEASE PREPARATION
     ======================================== */

  return db.runTransaction(
    async tx => {
      const [
        decision,
        prior,
        queued
      ] = await tx.getAll(
        review,

        release,

        task
      );

      /* ====================================
         PREVENT DUPLICATE RELEASE CREATION
         ==================================== */

      if (
        prior.exists ||
        queued.exists
      ) {
        if (
          !prior.exists ||

          !queued.exists ||

          queued.get("digest") !==
            prior.get("digest")
        ) {
          throw Error(
            "Inconsistent release"
          );
        }

        return "existing";
      }

      const d = decision.data();

      /* ====================================
         VERIFY FINAL CUSTOMER APPROVAL
         ==================================== */

      if (
        !d ||

        d.mode !== "live" ||

        d.state !== "approved" ||

        !Number.isSafeInteger(
          d.createdAt
        ) ||

        !/^[a-f0-9]{40}$/.test(
          d.session
        ) ||

        id !== hash(
          JSON.stringify([
            "live",

            d.owner,

            d.project,

            d.job,

            d.receipt
          ])
        )
      ) {
        return "skipped";
      }

      const {
        owner,
        project,
        job,
        receipt
      } = d;

      /* ====================================
         VERIFY ACTIVE CUSTOMER WEBSITE
         ==================================== */

      const p = await access(
        db,

        tx,

        job,

        owner
      );

      if (
        !p ||

        p.mode !== "live" ||

        p.receipt !== receipt ||

        p.project !== project
      ) {
        return "blocked";
      }

      /* ====================================
         RETRIEVE BUILD AND PAYMENT RECORDS
         ==================================== */

      const build = db.doc(
        "coreBuildJobs/" + job
      );

      const [
        b,
        agreement,
        purchase
      ] = await tx.getAll(
        build,

        db.doc(
          "coreAgreements/" + job
        ),

        db.doc(
          "appBuilderPurchases/" +
          project
        )
      );

      /* VERIFY COMMERCIAL ELIGIBILITY */

      if (
        agreement.get(
          "paymentStatus"
        ) !== "verified" ||

        purchase.get("mode") !==
          "live" ||

        purchase.get("status") ===
          "test_purchase"
      ) {
        return "blocked";
      }

      /* ====================================
         IDENTIFY APPROVED WEBSITE VERSION
         ==================================== */

      const original =
        receipt === b.get(
          "workflow.receipts.packageDemo"
        );

      let sourceRef = build
        .collection("artifacts")
        .doc("package-v1");

      let expected = b.get(
        "workflow.receipts.tests"
      );

      /* ====================================
         VERIFY REVISED WEBSITE RELEASE
         ==================================== */

      if (!original) {
        const rid =
          p.row.get("revisionId");

        const candidate =
          p.row.get("candidateId");

        const ref = db.doc(
          "coreWebsiteRevisions/" +
          rid
        );

        const r = (
          await tx.get(ref)
        ).data();

        /* VERIFY DELIVERED REVISION */

        if (
          !r ||

          r.status !== "delivered" ||

          r.deliveredReceipt !==
            receipt ||

          r.candidateId !==
            candidate ||

          r.checkedDigest !==
            p.row.get("digest") ||

          r.candidateDigest !==
            r.checkedDigest ||

          r.mode !== "live" ||

          r.job !== job ||

          r.owner !== owner ||

          r.project !== project ||

          typeof r.qualityRun !==
            "string" ||

          !/^[\w-]{1,128}$/.test(
            r.qualityRun
          )
        ) {
          return "blocked";
        }

        /* ==================================
           VERIFY REVISION QUALITY APPROVAL
           ================================== */

        const q = (
          await tx.get(
            ref
              .collection("qualityRuns")
              .doc(r.qualityRun)
          )
        ).data();

        if (
          !q ||

          q.outcome !== "passed" ||

          q.mode !== "live" ||

          q.candidateId !== candidate ||

          q.digest !== r.checkedDigest ||

          q.base !== b.get(
            "workflow.receipts.generate"
          )
        ) {
          return "blocked";
        }

        expected =
          "checked-v1-" + q.digest;

        /* SELECT APPROVED REVISION SOURCE */

        sourceRef = ref
          .collection("candidates")
          .doc(candidate);
      }

      /* ====================================
         RETRIEVE APPROVED SOURCE MANIFEST
         ==================================== */

      const s = (
        await tx.get(sourceRef)
      ).data();

      if (
        !s ||

        s.owner !== owner ||

        s.project !== project ||

        s.mode !== "live" ||

        (
          original
            ? s.receipt !== receipt
            : s.job !== job
        ) ||

        s.base !== b.get(
          "workflow.receipts.generate"
        ) ||

        expected !==
          "checked-v1-" + s.digest ||

        !Number.isInteger(s.count) ||

        s.count < 1 ||

        s.count > 20
      ) {
        throw Error(
          "Unverified source"
        );
      }

      /* ====================================
         RETRIEVE COMPLETE WEBSITE SOURCE
         ==================================== */

      const parts = await tx.getAll(
        ...Array.from(
          {
            length: s.count
          },

          (_, i) =>
            sourceRef
              .collection("chunks")
              .doc(String(i))
        )
      );

      const chunks = parts.map(
        part =>
          part.get("data")
      );

      /* VERIFY SOURCE BEFORE STORAGE */

      const entries = verifySource(
        s,

        chunks,

        original
      );

      /* ====================================
         CREATE PERMANENT RELEASE IDENTITY
         ==================================== */

      const common = {
        reviewId: id,

        owner,

        project,

        job,

        receipt,

        mode: "live",

        base: s.base,

        digest: s.digest,

        approvedAt:
          d.createdAt,

        createdAt:
          Date.now()
      };

      /* ====================================
         STORE APPROVED WEBSITE SNAPSHOT
         ==================================== */

      chunks.forEach(
        (data, i) =>
          tx.create(
            release

              .collection("chunks")

              .doc(String(i)),

            {
              data
            }
          )
      );

      /* REGISTER APPROVED SOURCE MANIFEST */

      tx.create(
        release,

        {
          ...common,

          entries,

          bytes: s.bytes,

          count: s.count,

          format:
            "approved-source-v1"
        }
      );

      /* ====================================
         REGISTER PRODUCTION DEPLOYMENT JOB
         ==================================== */

      tx.create(
        task,

        {
          ...common,

          status:
            "awaiting_production_checks",

          attempts: 0
        }
      );

      return "prepared";
    }
  );
}
