import "server-only";

import {
  isDeepStrictEqual
} from "node:util";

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

import {
  AccessDenied,
  checkAccount
} from "./productionAccess";

import {
  productId,
  valid
} from "./productLinks";

/* ==========================================
   STOCKAI-PRO
   PRODUCTION WEBSITE DEPLOYMENT PREPARATION
   ========================================== */

export async function prepareWebsiteDeployment(
  db: Firestore,
  id: string
) {
  /* VERIFY PRODUCTION REVIEW IDENTIFIER */

  if (!valid(id)) {
    return "blocked";
  }

  try {
    return await db.runTransaction(
      async (tx) => {
        /* ====================================
           IDENTIFY PRODUCTION SOURCE AND
           EXISTING DEPLOYMENT REQUEST
           ==================================== */

        const source = db.doc(
          "coreWebsiteProductionSources/" +
          id
        );

        const request = db.doc(
          "coreWebsiteDeployments/" +
          id
        );

        const [
          output,
          prior
        ] = await tx.getAll(
          source,
          request
        );

        const d = output.data();

        if (!d) {
          return "blocked";
        }

        /* ====================================
           WAIT FOR PRODUCTION QUALITY CHECKS
           ==================================== */

        if (
          [
            "awaiting_converted_checks",
            "converted_checking"
          ].includes(d.status)
        ) {
          return "waiting";
        }

        const {
          owner,
          job,
          project,
          receipt,
          digest,
          convertedCheck
        } = d;

        /* ====================================
           VERIFY SUCCESSFULLY TESTED SOURCE
           ==================================== */

        if (
          d.status !==
            "converted_checks_passed" ||

          d.reason !== "passed" ||

          d.deploymentAuthorised !== false ||

          d.format !==
            "production-source-v1" ||

          d.mode !== "live" ||

          d.reviewId !== id ||

          !valid(digest) ||

          !valid(d.sourceDigest) ||

          !valid(d.fingerprint) ||

          !valid(d.databaseSchemaId) ||

          d.checkedDigest !== digest ||

          !Number.isInteger(d.count) ||

          d.count < 1 ||

          d.count > 20 ||

          typeof convertedCheck !==
            "string" ||

          !/^[a-f0-9-]{36}$/.test(
            convertedCheck
          ) ||

          typeof job !== "string" ||

          !/^brief-[a-f0-9]{64}$/.test(
            job
          ) ||

          id !== hash(
            JSON.stringify([
              "live",
              owner,
              project,
              job,
              receipt
            ])
          ) ||

          project !==
            "project-" +
            hash(
              JSON.stringify([
                owner,
                job,
                "live"
              ])
            ) ||

          owner ===
            process.env.CORE_TEST_CUSTOMER_UID
        ) {
          return "blocked";
        }

        /* ====================================
           VERIFY PURCHASED WEBSITE AUTHORITY
           ==================================== */

        const current = await access(
          db,
          tx,
          job,
          owner
        );

        if (
          !current ||

          current.mode !== "live" ||

          current.project !== project ||

          current.receipt !== receipt
        ) {
          return "blocked";
        }

        /* VERIFY CUSTOMER ACCOUNT STATUS */

        await checkAccount(
          db,
          tx,
          owner
        );

        /* ====================================
           IDENTIFY CUSTOMER PRODUCT AND
           ISOLATED PRODUCTION DATABASE
           ==================================== */

        const product =
          productId(job);

        const build = db.doc(
          "coreBuildJobs/" + job
        );

        const root = db.doc(
          "tenants/" +
          owner +
          "/projects/" +
          project +
          "/environments/live-production"
        );

        /* ====================================
           RETRIEVE DEPLOYMENT AUTHORITIES
           ==================================== */

        const [
          check,
          candidate,
          plan,
          review,
          agreement,
          payment,
          purchase,
          link,
          jobRow,
          task,
          env,
          binding,
          platform
        ] = await tx.getAll(
          source
            .collection("convertedChecks")
            .doc(convertedCheck),

          db.doc(
            "coreWebsiteConversionCandidates/" +
            id
          ),

          db.doc(
            "coreWebsiteConversionPlans/" +
            id
          ),

          db.doc(
            "coreWebsiteReviews/" + id
          ),

          db.doc(
            "coreAgreements/" + job
          ),

          db.doc(
            "coreWebsitePayments/" + job
          ),

          db.doc(
            "appBuilderPurchases/" +
            project
          ),

          db.doc(
            "coreProductLinks/" + product
          ),

          build,

          build
            .collection("tasks")
            .doc("packageDemo"),

          root,

          root
            .collection("_releases")
            .doc(id),

          db.doc(
            "settings/platform"
          )
        );

        /* ====================================
           VERIFY PRODUCTION CONVERSION AND
           INDEPENDENT QUALITY CHECK RESULTS
           ==================================== */

        const input =
          candidate.get("input");

        if (
          !platform.exists ||

          !input ||

          candidate.get("status") !==
            "converted" ||

          candidate.get(
            "deploymentAuthorised"
          ) !== false ||

          candidate.get("outputPath") !==
            source.path ||

          candidate.get("outputDigest") !==
            digest ||

          input.reviewId !== id ||

          input.sourceDigest !==
            d.sourceDigest ||

          input.fingerprint !==
            d.fingerprint ||

          !valid(input.image) ||

          check.get("image") !==
            input.image ||

          check.get("reason") !==
            "passed" ||

          check.get("checkedAt") !==
            d.updated ||

          check.get("digest") !==
            digest ||

          check.get("sourceDigest") !==
            d.sourceDigest ||

          check.get("receipt") !==
            receipt ||

          review.get("state") !==
            "approved" ||

          [
            "owner",
            "project",
            "job",
            "mode",
            "receipt"
          ].some(
            (k) =>
              input[k] !== d[k] ||

              plan.get(k) !== d[k] ||

              review.get(k) !== d[k]
          )
        ) {
          return "blocked";
        }

        /* ====================================
           REVALIDATE ORIGINAL CUSTOMER PAYMENT
           ==================================== */

        const a = agreement.data();

        const p = payment.data();

        const approval =
          a?.approval;

        if (
          !a ||

          !p ||

          !approval ||

          a.owner !== owner ||

          a.paymentStatus !==
            "verified" ||

          a.terms?.engine !==
            "website" ||

          a.terms.mode !== "live" ||

          a.terms.currency !==
            "ZAR" ||

          a.terms.id !== job ||

          a.receipt?.project !==
            project ||

          a.receipt.mode !==
            "live" ||

          a.receipt.id !== job ||

          !valid(a.digest) ||

          approval.digest !==
            a.digest ||

          approval.reviewId !== id ||

          approval.receipt !==
            receipt ||

          approval.version !==
            a.terms.version ||

          approval.version !==
            review.get("previewVersion") ||

          approval.round !==
            review.get("approvedRound") ||

          approval.approvedAt !==
            review.get("createdAt") ||

          review.get("previewDigest") !==
            a.digest ||

          p.id !== job ||

          p.uid !== owner ||

          p.mode !== "live" ||

          p.project !== project ||

          p.digest !== a.digest ||

          p.state !== "verified" ||

          !p.verifiedAt ||

          !a.paymentVerifiedAt ||

          typeof p.reference !==
            "string" ||

          !p.reference.startsWith(
            "stockai-web-" +
            job.slice(6) +
            "-"
          ) ||

          p.reference !==
            a.paymentReference ||

          p.reference !==
            purchase.get("paymentReference") ||

          !Number.isSafeInteger(
            p.amount
          ) ||

          p.amount <= 0 ||

          p.amount !== a.terms.price ||

          p.amount !== a.receipt.price ||

          p.amount !==
            purchase.get("amount") ||

          purchase.get("status") !==
            "paid" ||

          purchase.get("mode") !==
            "live" ||

          purchase.get("reviewId") !==
            id ||

          purchase.get("approvedReceipt") !==
            receipt ||

          purchase.get("digest") !==
            a.digest ||

          jobRow.get("approvedReviewId") !==
            id
        ) {
          return "blocked";
        }

        /* ====================================
           VERIFY PRODUCTION DOMAIN REQUIREMENT
           ==================================== */

        const domain =
          plan.get("domain");

        /* ====================================
           VERIFY DATABASE REGISTRATION AND
           CUSTOMER PRODUCTION REQUIREMENTS
           ==================================== */

        if (
          ![
            "existing",
            "subdomain"
          ].includes(domain) ||

          domain !== a.terms.domain ||

          plan.get("status") !==
            "planned" ||

          plan.get(
            "deploymentAuthorised"
          ) !== false ||

          plan.get("reviewId") !== id ||

          plan.get("fingerprint") !==
            d.fingerprint ||

          plan.get("sourceDigest") !==
            d.sourceDigest ||

          plan.get("architecture") !==
            input.architecture ||

          [
            "changes",
            "integrations",
            "finance",
            "missingSettings"
          ].some(
            (k) =>
              !Array.isArray(
                plan.get(k)
              ) ||

              plan.get(k).length !== 0
          ) ||

          plan.get("root") !==
            root.path ||

          input.root !== root.path ||

          env.get("environment") !==
            "live-production" ||

          env.get("owner") !== owner ||

          env.get("project") !== project ||

          env.get("status") !==
            "registered" ||

          binding.get("owner") !==
            owner ||

          binding.get("project") !==
            project ||

          binding.get("reviewId") !==
            id ||

          binding.get("sourceDigest") !==
            d.sourceDigest ||

          [
            env.get("schemaId"),

            binding.get("schemaId"),

            plan.get("databaseSchemaId"),

            input.databaseSchemaId
          ].some(
            (v) =>
              v !== d.databaseSchemaId
          )
        ) {
          return "blocked";
        }

        /* ====================================
           PREPARE CUSTOMER PRODUCT CREDENTIALS

           The existing directory system uses
           the original packaging receipt.

           The production hosting system uses
           the customer-approved website source.
           ==================================== */

        const pack = jobRow.get(
          "workflow.receipts.packageDemo"
        );

        const version =
          link.get("version");

        if (
          typeof pack !== "string" ||

          !/^package-v1-[a-f0-9]{64}$/.test(
            pack
          ) ||

          d.product !== product ||

          d.directoryRelease !==
            hash(pack) ||

          task.get("status") !==
            "completed" ||

          task.get("receipt") !== pack ||

          link.get("permission") !==
            "directory" ||

          link.get("protocol") !== 1 ||

          link.get("source") !==
            d.base ||

          link.get("assistant") !==
            jobRow.get(
              "workflow.receipts.assistant"
            ) ||

          !Number.isSafeInteger(version) ||

          version < 0
        ) {
          return "blocked";
        }

        /* ====================================
           CREATE CUSTOMER DEPLOYMENT SPECIFICATION

           Store references and configuration
           requirements without storing private
           runtime credentials.
           ==================================== */

        const spec = {
          reviewId: id,

          owner,

          project,

          job,

          mode: "live",

          receipt,

          domain,

          sourcePath:
            source.path,

          digest,

          sourceDigest:
            d.sourceDigest,

          convertedCheck,

          image:
            input.image,

          fingerprint:
            d.fingerprint,

          databaseRoot:
            root.path,

          databaseSchemaId:
            d.databaseSchemaId,

          directory: {
            product,

            pack,

            release:
              hash(pack),

            variable:
              "STOCKAI_DIRECTORY_SECRET"
          }
        };

        /* ====================================
           PREVENT DUPLICATE DEPLOYMENT REQUESTS

           Preserve existing hosting activity
           and previously prepared requests.
           ==================================== */

        if (prior.exists) {
          return isDeepStrictEqual(
            prior.get("spec"),
            spec
          )
            ? "existing"
            : "blocked";
        }

        /* ====================================
           FINAL PRODUCTION SOURCE VERIFICATION
           ==================================== */

        const chunks = await tx.getAll(
          ...Array.from(
            {
              length: d.count
            },

            (_, i) =>
              source
                .collection("chunks")
                .doc(String(i))
          )
        );

        verifySource(
          d,

          chunks.map(
            (c) => c.get("data")
          ),

          true
        );

        /* ====================================
           REGISTER PERMANENT HOSTING REQUEST

           Runtime credentials are issued when
           the hosting worker can install them.

           Publication remains disabled until
           hosting and domain checks complete.
           ==================================== */

        tx.create(
          request,
          {
            spec,

            expectedKeyVersion:
              version,

            status:
              "awaiting_hosting",

            deploymentAuthorised:
              false,

            attempts:
              0,

            createdAt:
              Date.now()
          }
        );

        return "prepared";
      }
    );
  } catch (e) {
    /* CUSTOMER ACCESS OR OWNERSHIP FAILURE */

    if (e instanceof AccessDenied) {
      return "blocked";
    }

    throw e;
  }
}
