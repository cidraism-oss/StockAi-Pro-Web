import "server-only";

import {
  registerProductionDatabase
} from "./productionDatabase";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  access,
  hash
} from "./previewAccess.mjs";

import {
  productionPlan
} from "./productionPlan";

/* ==========================================
   STOCKAI CORE
   WEBSITE PRODUCTION CONVERSION SERVICE
   ========================================== */

export async function planWebsiteConversion(
  db: Firestore,

  id: string
) {
  /* VERIFY PRODUCTION RELEASE IDENTIFIER */

  if (
    !/^[a-f0-9]{64}$/.test(id)
  ) {
    return "blocked";
  }

  /* ========================================
     TRANSACTIONAL PRODUCTION PLANNING
     ======================================== */

  return db.runTransaction(
    async tx => {
      const release = db.doc(
        "coreWebsiteReleases/" + id
      );

      const plan = db.doc(
        "coreWebsiteConversionPlans/" +
        id
      );

      /* ====================================
         RETRIEVE RELEASE AUTHORITIES
         ==================================== */

      const [
        source,

        queue,

        review,

        prior
      ] = await tx.getAll(
        release,

        db.doc(
          "coreWebsitePublishQueue/" +
          id
        ),

        db.doc(
          "coreWebsiteReviews/" +
          id
        ),

        plan
      );

      const s = source.data();

      /* ====================================
         VERIFY CUSTOMER-APPROVED RELEASE
         ==================================== */

      if (
        !s ||

        s.mode !== "live" ||

        s.reviewId !== id ||

        review.get("state") !==
          "approved" ||

        review.get("createdAt") !==
          s.approvedAt ||

        [
          "job",

          "owner",

          "project",

          "receipt",

          "mode"
        ].some(
          field =>
            review.get(field) !==
              s[field]
        ) ||

        [
          "job",

          "owner",

          "project",

          "receipt",

          "mode",

          "digest",

          "base",

          "reviewId"
        ].some(
          field =>
            queue.get(field) !==
              s[field]
        ) ||

        id !== hash(
          JSON.stringify([
            "live",

            s.owner,

            s.project,

            s.job,

            s.receipt
          ])
        ) ||

        !Number.isInteger(
          s.count
        ) ||

        s.count < 1 ||

        s.count > 20
      ) {
        return "blocked";
      }

      /* ====================================
         VERIFY CURRENT CUSTOMER AUTHORITY
         ==================================== */

      const active = await access(
        db,

        tx,

        s.job,

        s.owner
      );

      if (
        !active ||

        active.mode !== "live" ||

        active.project !== s.project ||

        active.receipt !== s.receipt
      ) {
        return "blocked";
      }

      /* ====================================
         RETRIEVE ORIGINAL WEBSITE DESIGN
         ==================================== */

      const job = db.doc(
        "coreBuildJobs/" + s.job
      );

      const [
        build,

        architecture
      ] = await tx.getAll(
        job,

        job

          .collection("artifacts")

          .doc("architecture-v1")
      );

      const a = architecture.data();

      /* VERIFY APPROVED ARCHITECTURE */

      if (
        !a ||

        a.quoteId !== s.job ||

        a.mode !== "live" ||

        a.owner !== s.owner ||

        a.project !== s.project ||

        !/^[a-f0-9]{64}$/.test(
          a.digest
        ) ||

        build.get(
          "workflow.receipts.design"
        ) !==
          "architecture-v1-" +
          a.digest ||

        build.get(
          "workflow.receipts.generate"
        ) !== s.base
      ) {
        return "blocked";
      }

      /* ====================================
         RETRIEVE APPROVED WEBSITE SOURCE
         ==================================== */

      const parts = await tx.getAll(
        ...Array.from(
          {
            length:
              s.count
          },

          (_, i) =>
            release

              .collection("chunks")

              .doc(String(i))
        )
      );

      /* ====================================
         GENERATE PRODUCTION REQUIREMENTS
         ==================================== */

      const result = productionPlan(
        s,

        parts.map(
          part =>
            part.get("data")
        ),

        a.design,

        process.env
      );

      /* CREATE UNIQUE PRODUCTION PLAN ID */

      const fingerprint = hash(
        JSON.stringify([
          id,

          a.digest,

          result
        ])
      );

      /* ====================================
         PROTECT EXISTING CONVERSION PLANS
         ==================================== */

      if (
        prior.exists &&

        (
          prior.get(
            "sourceDigest"
          ) !== s.digest ||

          prior.get(
            "architecture"
          ) !== a.digest ||

          prior.get("owner") !==
            s.owner ||

          prior.get("project") !==
            s.project ||

          prior.get("receipt") !==
            s.receipt ||

          prior.get("job") !==
            s.job ||

          prior.get("mode") !==
            "live" ||

          prior.get("reviewId") !==
            id ||

          prior.get("status") !==
            "planned" ||

          prior.get(
            "deploymentAuthorised"
          ) !== false
        )
      ) {
        return "blocked";
      }

      /* ====================================
         REGISTER LIVE CUSTOMER DATABASE
         ==================================== */

      const schemaId =
        await registerProductionDatabase(
          db,

          tx,

          {
            owner:
              s.owner,

            project:
              s.project,

            reviewId:
              id,

            mode:
              s.mode,

            architecture:
              a.digest,

            plan:
              result
          }
        );

      /* ====================================
         PREVENT DUPLICATE PROVISIONING
         ==================================== */

      if (
        prior.exists &&

        prior.get(
          "fingerprint"
        ) === fingerprint &&

        prior.get(
          "databaseSchemaId"
        ) === schemaId
      ) {
        return "unchanged";
      }

      /* ====================================
         STORE CUSTOMER PRODUCTION PLAN
         ==================================== */

      tx.set(
        plan,

        {
          ...result,

          reviewId:
            id,

          owner:
            s.owner,

          project:
            s.project,

          job:
            s.job,

          receipt:
            s.receipt,

          mode:
            "live",

          architecture:
            a.digest,

          fingerprint,

          databaseSchemaId:
            schemaId,

          status:
            "planned",

          createdAt:
            prior.get("createdAt") ??
            Date.now(),

          updated:
            Date.now()
        }
      );

      return "planned";
    }
  );
}
