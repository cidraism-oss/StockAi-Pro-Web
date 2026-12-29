import "server-only";

import {
  convertWebsiteSource
} from "./convertWebsiteSource";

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
  AccessDenied,
  checkAccount
} from "./productionAccess";

import {
  productionPlan
} from "./productionPlan";

import {
  registerProductionDatabase
} from "./productionDatabase";

/* ==========================================
   STOCKAI-PRO
   WEBSITE PRODUCTION CONVERSION EXECUTION
   ========================================== */

export async function stageWebsiteConversion(
  db: Firestore,
  id: string
) {
  /* VERIFY PRODUCTION RELEASE IDENTIFIER */

  if (
    !/^[a-f0-9]{64}$/.test(id)
  ) {
    return "blocked";
  }

  try {
    return await db.runTransaction(
      async (tx) => {
        /* ====================================
           RETRIEVE PRODUCTION QUALITY QUEUE
           ==================================== */

        const queue = db.doc(
          "coreWebsitePublishQueue/" + id
        );

        const task = (
          await tx.get(queue)
        ).data();

        if (!task) {
          return "blocked";
        }

        /* ====================================
           WAIT FOR EXISTING PRODUCTION WORKER
           ==================================== */

        if (
          [
            "awaiting_production_checks",
            "production_checking"
          ].includes(task.status)
        ) {
          return "waiting";
        }

        /* ====================================
           VERIFY SUCCESSFUL QUALITY CHECK
           ==================================== */

        const token =
          task.productionCheck;

        if (
          task.status !==
            "production_checks_passed" ||

          task.reason !== "passed" ||

          task.checkedDigest !==
            task.digest ||

          task.mode !== "live" ||

          task.reviewId !== id ||

          typeof token !== "string" ||

          !/^[a-f0-9-]{36}$/.test(token)
        ) {
          return "blocked";
        }

        const {
          job,
          owner,
          project,
          receipt,
          digest,
          base
        } = task;

        /* ====================================
           VERIFY APPROVED WEBSITE IDENTITY
           ==================================== */

        if (
          id !== hash(
            JSON.stringify([
              "live",
              owner,
              project,
              job,
              receipt
            ])
          )
        ) {
          return "blocked";
        }

        /* ====================================
           VERIFY CURRENT CUSTOMER AND
           PURCHASED WEBSITE ACCESS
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
           IDENTIFY PERMANENT WEBSITE RECORDS
           ==================================== */

        const release = db.doc(
          "coreWebsiteReleases/" + id
        );

        const build = db.doc(
          "coreBuildJobs/" + job
        );

        const candidate = db.doc(
          "coreWebsiteConversionCandidates/" +
          id
        );

        /* ====================================
           RETRIEVE PRODUCTION AUTHORITIES
           ==================================== */

        const [
          check,
          source,
          review,
          plan,
          row,
          design,
          prior
        ] = await tx.getAll(
          queue
            .collection("productionChecks")
            .doc(token),

          release,

          db.doc(
            "coreWebsiteReviews/" + id
          ),

          db.doc(
            "coreWebsiteConversionPlans/" +
            id
          ),

          build,

          build
            .collection("artifacts")
            .doc("architecture-v1"),

          candidate
        );

        const s = source.data();

        const p = plan.data();

        const a = design.data();

        const identity = [
          "owner",
          "project",
          "job",
          "receipt",
          "mode"
        ];

        /* ====================================
           VERIFY ORIGINAL SOURCE, REVIEW AND
           PRODUCTION ARCHITECTURE
           ==================================== */

        if (
          !s ||

          !p ||

          !a ||

          !Number.isInteger(s.count) ||

          s.count < 1 ||

          s.count > 20 ||

          identity.some(
            (k) =>
              s[k] !== task[k] ||

              review.get(k) !== task[k] ||

              p[k] !== task[k]
          ) ||

          s.reviewId !== id ||

          s.digest !== digest ||

          s.base !== base ||

          s.approvedAt !==
            task.approvedAt ||

          review.get("state") !==
            "approved" ||

          review.get("createdAt") !==
            s.approvedAt ||

          check.get("reason") !==
            "passed" ||

          check.get("digest") !==
            digest ||

          check.get("receipt") !==
            receipt ||

          check.get("checkedAt") !==
            task.updated ||

          !/^[a-f0-9]{64}$/.test(
            check.get("image")
          ) ||

          p.reviewId !== id ||

          p.status !== "planned" ||

          p.deploymentAuthorised !==
            false ||

          p.sourceDigest !== digest ||

          p.architecture !== a.digest ||

          a.owner !== owner ||

          a.project !== project ||

          a.mode !== "live" ||

          a.quoteId !== job ||

          row.get(
            "workflow.receipts.design"
          ) !==
            "architecture-v1-" +
            a.digest ||

          row.get(
            "workflow.receipts.generate"
          ) !== base
        ) {
          return "blocked";
        }

        /* ====================================
           RETRIEVE ORIGINAL APPROVED SOURCE
           ==================================== */

        const chunks = await tx.getAll(
          ...Array.from(
            {
              length: s.count
            },

            (_, i) =>
              release
                .collection("chunks")
                .doc(String(i))
          )
        );

        /* ====================================
           RECONSTRUCT PRODUCTION REQUIREMENTS
           ==================================== */

        const expected = productionPlan(
          s,

          chunks.map(
            (c) => c.get("data")
          ),

          a.design,

          process.env
        );

        /* ====================================
           VERIFY PRODUCTION PLAN FINGERPRINT
           ==================================== */

        const fingerprint = hash(
          JSON.stringify([
            id,
            a.digest,
            expected
          ])
        );

        if (
          p.fingerprint !== fingerprint ||

          Object.entries(expected).some(
            ([k, value]) =>
              !isDeepStrictEqual(
                p[k],
                value
              )
          )
        ) {
          return "blocked";
        }

        /* ====================================
           PREVENT INCOMPLETE CONVERSION

           Unresolved preview features,
           financial modules, external services
           or missing configuration must be
           addressed before conversion.
           ==================================== */

        if (
          expected.changes.length ||

          expected.finance.length ||

          expected.integrations.length ||

          expected.missingSettings.length
        ) {
          return "requirements";
        }

        /* ====================================
           VERIFY CUSTOMER DATABASE LOCATION
           ==================================== */

        const root = db.doc(
          expected.root
        );

        const [
          env,
          binding
        ] = await tx.getAll(
          root,

          root
            .collection("_releases")
            .doc(id)
        );

        /* ====================================
           VERIFY EXISTING DATABASE REGISTRATION
           ==================================== */

        if (
          !env.exists ||

          !binding.exists ||

          env.get("schemaId") !==
            p.databaseSchemaId ||

          binding.get("schemaId") !==
            p.databaseSchemaId
        ) {
          return "blocked";
        }

        /* ====================================
           REVALIDATE PRODUCTION DATABASE

           No demonstration records are
           imported into production.
           ==================================== */

        const schemaId =
          await registerProductionDatabase(
            db,
            tx,
            {
              owner,

              project,

              reviewId: id,

              mode: "live",

              architecture:
                a.digest,

              plan:
                expected
            }
          );

        if (
          schemaId !== p.databaseSchemaId
        ) {
          return "blocked";
        }

        /* ====================================
           CREATE VERIFIED CONVERSION INPUT
           ==================================== */

        const input = {
          reviewId: id,

          owner,

          project,

          job,

          mode: "live",

          receipt,

          base,

          releasePath:
            release.path,

          sourceDigest:
            digest,

          manifestDigest:
            expected.manifestDigest,

          architecture:
            a.digest,

          fingerprint,

          databaseSchemaId:
            schemaId,

          root:
            expected.root,

          productionCheck:
            token,

          image:
            check.get("image"),

          modules:
            expected.modules,

          requiredChecks:
            expected.requiredChecks
        };

        /* ====================================
           IDENTIFY SEPARATE PRODUCTION SOURCE
           ==================================== */

        const output = db.doc(
          "coreWebsiteProductionSources/" +
          id
        );

        const saved = await tx.get(output);

        /* ====================================
           PROTECT EXISTING CONVERSION RECORDS
           ==================================== */

        if (prior.exists) {
          if (
            !isDeepStrictEqual(
              prior.get("input"),
              input
            ) ||

            prior.get(
              "deploymentAuthorised"
            ) !== false
          ) {
            return "blocked";
          }

          /* PRESERVE SUCCESSFULLY CONVERTED FILES */

          if (
            prior.get("status") ===
              "converted"
          ) {
            return (
              saved.exists &&

              saved.get("reviewId") === id &&

              saved.get("sourceDigest") ===
                digest &&

              saved.get("fingerprint") ===
                fingerprint &&

              saved.get("digest") ===
                prior.get("outputDigest")
            )
              ? "existing"
              : "blocked";
          }

          /* ALLOW EXISTING PENDING CANDIDATES */

          if (
            prior.get("status") !==
              "awaiting_conversion"
          ) {
            return "blocked";
          }
        }

        /* PREVENT OVERWRITING EXISTING SOURCE */

        if (saved.exists) {
          return "blocked";
        }

        const now = Date.now();

        const record = {
          input,

          createdAt:
            prior.get("createdAt") ?? now,

          deploymentAuthorised:
            false
        };

        /* ====================================
           EXECUTE WEBSITE SOURCE CONVERSION
           ==================================== */

        let converted;

        try {
          converted = convertWebsiteSource(
            s,

            chunks.map(
              (c) => c.get("data")
            ),

            a.design.screens,

            row.get(
              "workflow.receipts.packageDemo"
            )
          );
        } catch {
          /* ==================================
             RECORD CONVERSION FAILURE

             Preserve the original approved
             website for controlled review.
             ================================== */

          tx.set(
            candidate,
            {
              ...record,

              status:
                "conversion_failed",

              failedAt:
                now,

              reason:
                "source_requires_review"
            },
            {
              merge: true
            }
          );

          return "blocked";
        }

        /* ====================================
           RETRIEVE VERIFIED PRODUCTION PACKAGE
           ==================================== */

        const {
          manifest,
          parts
        } = converted;

        /* ====================================
           STORE SEPARATE PRODUCTION FILES

           The original customer-approved
           source remains unchanged.
           ==================================== */

        parts.forEach(
          (data, i) => {
            tx.create(
              output
                .collection("chunks")
                .doc(String(i)),

              {
                data
              }
            );
          }
        );

        /* ====================================
           REGISTER PRODUCTION SOURCE MANIFEST

           Additional production tests must
           pass before publication.
           ==================================== */

        tx.create(
          output,
          {
            ...manifest,

            reviewId: id,

            owner,

            project,

            job,

            mode: "live",

            receipt,

            sourceDigest:
              digest,

            fingerprint,

            databaseSchemaId:
              schemaId,

            status:
              "awaiting_converted_checks",

            deploymentAuthorised:
              false,

            createdAt:
              now
          }
        );

        /* ====================================
           RECORD SUCCESSFUL SOURCE CONVERSION
           ==================================== */

        tx.set(
          candidate,
          {
            ...record,

            status:
              "converted",

            convertedAt:
              now,

            outputDigest:
              manifest.digest,

            outputPath:
              output.path
          },
          {
            merge: true
          }
        );

        /* PRESERVE EXISTING SCHEDULER RESPONSES */

        return prior.exists
          ? "existing"
          : "staged";
      }
    );
  } catch (error) {
    /* CUSTOMER ACCESS OR OWNERSHIP FAILURE */

    if (error instanceof AccessDenied) {
      return "blocked";
    }

    throw error;
  }
}
