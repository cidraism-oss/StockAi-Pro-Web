import "server-only";

import {
  FieldValue,
  type Firestore
} from "firebase-admin/firestore";

import {
  isDeepStrictEqual
} from "node:util";

import {
  hash
} from "./previewAccess.mjs";

import {
  AccessDenied,
  checkAccount
} from "./productionAccess";

import {
  classify,
  type Quote
} from "./quotes";

/* ==========================================
   STOCKAI-PRO
   VERIFIED WEBSITE PURCHASE ACTIVATION
   ========================================== */

const key = (parts: unknown[]) =>
  hash(JSON.stringify(parts));

const packageId = (s: unknown) =>
  typeof s === "string" &&
  /^package-v1-[a-f0-9]{64}$/.test(s);

/* ==========================================
   ACTIVATE CUSTOMER WEBSITE PURCHASE
   ========================================== */

export async function activateWebsitePurchase(
  db: Firestore,
  reviewId: string
) {
  /* VERIFY CUSTOMER REVIEW IDENTIFIER */

  if (!/^[a-f0-9]{64}$/.test(reviewId)) {
    return "blocked";
  }

  try {
    return await db.runTransaction(
      async (tx) => {
        /* ====================================
           RETRIEVE FINAL CUSTOMER APPROVAL
           ==================================== */

        const review = (
          await tx.get(
            db.doc(
              "coreWebsiteReviews/" + reviewId
            )
          )
        ).data();

        if (
          !review ||

          review.state !== "approved" ||

          review.mode !== "live"
        ) {
          return "blocked";
        }

        const {
          owner,
          job,
          project,
          receipt
        } = review;

        /* ====================================
           VERIFY APPROVED WEBSITE IDENTITY
           ==================================== */

        if (
          typeof job !== "string" ||

          !/^[\w-]{1,100}$/.test(job) ||

          typeof owner !== "string" ||

          !/^[\w-]{1,128}$/.test(owner) ||

          typeof project !== "string" ||

          !/^[\w-]{1,128}$/.test(project) ||

          !packageId(receipt) ||

          reviewId !== key([
            "live",
            owner,
            project,
            job,
            receipt
          ])
        ) {
          return "blocked";
        }

        /* ====================================
           ORIGINAL BUILD AND PURCHASE RECORDS
           ==================================== */

        const build = db.doc(
          "coreBuildJobs/" + job
        );

        const purchase = db.doc(
          "appBuilderPurchases/" + project
        );

        const [
          b,
          prior,
          agreement
        ] = await tx.getAll(
          build,

          purchase,

          db.doc(
            "coreAgreements/" + job
          )
        );

        /* ====================================
           PRESERVE EXISTING PURCHASED WEBSITES

           Previously purchased websites
           continue through their existing
           production release workflow.
           ==================================== */

        if (
          b.get("previewDigest") === undefined &&

          b.get("previewExpires") === undefined
        ) {
          return prior.exists
            ? "existing"
            : "blocked";
        }

        /* ====================================
           VERIFY PAYMENT CONFIRMATION
           ==================================== */

        const a = agreement.data();

        if (
          !a ||
          a.paymentStatus !== "verified"
        ) {
          return "waiting";
        }

        /* ====================================
           PREVENT DUPLICATE PURCHASES AND
           TEST CUSTOMER PRODUCTION BUILDS
           ==================================== */

        if (
          prior.exists ||

          owner ===
            process.env.CORE_TEST_CUSTOMER_UID ||

          !/^brief-[a-f0-9]{64}$/.test(job) ||

          project !==
            "project-" +
            key([
              owner,
              job,
              "live"
            ])
        ) {
          return "blocked";
        }

        /* ====================================
           VERIFY CUSTOMER ACCOUNT ACCESS
           ==================================== */

        await checkAccount(
          db,
          tx,
          owner
        );

        /* ====================================
           ORIGINAL PREVIEW PERMISSION
           ==================================== */

        const permit = db.doc(
          "coreWebsitePreviewPermits/" + job
        );

        const slot = db.doc(
          "coreWebsitePreviewSlots/" + owner
        );

        /* ====================================
           RETRIEVE COMMERCIAL AND WEBSITE
           AUTHORITY RECORDS
           ==================================== */

        const [
          payment,
          permission,
          reservation,
          quote,
          flags,
          platform,
          deployment,
          link
        ] = await tx.getAll(
          db.doc(
            "coreWebsitePayments/" + job
          ),

          permit,

          slot,

          db.doc(
            "coreQuotes/" + job
          ),

          db.doc(
            "settings/coreEngines"
          ),

          db.doc(
            "settings/platform"
          ),

          db.doc(
            "coreDemoDeployments/" + receipt
          ),

          db.doc(
            "coreProductLinks/" +
            hash("website-demo-v1:" + job)
          )
        );

        const p = payment.data();

        const v = permission.data();

        const q =
          quote.data() as Quote | undefined;

        const t = a.terms;

        const r = a.receipt;

        const approval = a.approval;

        const digest = a.digest;

        const original =
          b.get("workflow.receipts.packageDemo");

        const scope = b.get("scope");

        const round =
          v?.revisionsUsed ?? 0;

        const limit =
          v?.revisionLimit ?? 4;

        /* ====================================
           VERIFY PLATFORM OPERATING STATUS
           ==================================== */

        if (
          !platform.exists ||

          platform.get("maintenance") === true ||

          platform.get("demosPaused") === true ||

          flags.get("core") !== true ||

          flags.get("website") !== true ||

          link.get("paused") !== false ||

          deployment.get("receipt") !== receipt ||

          [
            deployment,
            link
          ].some(
            (row) =>
              row.get("job") !== job ||

              row.get("owner") !== owner ||

              row.get("project") !== project ||

              row.get("mode") !== "live"
          )
        ) {
          return "blocked";
        }

        /* ====================================
           VERIFY PAYMENT AND ORIGINAL AGREEMENT
           ==================================== */

        if (
          !p ||

          p.state !== "verified" ||

          p.mode !== "live" ||

          p.id !== job ||

          p.uid !== owner ||

          p.project !== project ||

          p.digest !== digest ||

          typeof p.reference !== "string" ||

          p.reference !== a.paymentReference ||

          !p.reference.startsWith(
            "stockai-web-" +
            job.slice(6) +
            "-"
          ) ||

          !p.verifiedAt ||

          !a.paymentVerifiedAt ||

          !Number.isSafeInteger(p.amount) ||

          p.amount <= 0 ||

          a.owner !== owner ||

          typeof digest !== "string" ||

          !/^[a-f0-9]{64}$/.test(digest) ||

          t?.id !== job ||

          t.mode !== "live" ||

          t.engine !== "website" ||

          t.currency !== "ZAR" ||

          t.price !== p.amount ||

          !Array.isArray(t.finance) ||

          t.finance.length ||

          r?.id !== job ||

          r.project !== project ||

          r.mode !== "live" ||

          r.price !== p.amount ||

          r.monthly !== t.monthly ||

          r.version !== t.version ||

          !Number.isSafeInteger(t.version) ||

          t.version < 1 ||

          job !==
            "brief-" +
            key([
              owner,
              t.version,
              a.fingerprint
            ])
        ) {
          return "blocked";
        }

        /* ====================================
           VERIFY ORIGINAL CUSTOMER QUOTATION

           Preserve automatic pricing and
           authorised Super Admin approvals.
           ==================================== */

        if (
          !q ||

          q.customer !== owner ||

          q.engine !== "website" ||

          quote.get("briefVersion") !== t.version ||

          quote.get("briefFingerprint") !==
            a.fingerprint ||

          quote.get("currency") !== "ZAR" ||

          !Array.isArray(q.lines) ||

          !q.lines.length ||

          !(
            (
              q.status === "automatic" &&

              !q.decision &&

              classify(
                q,
                q.threshold
              ) === "automatic"
            ) ||

            (
              q.status === "approved" &&

              process.env.STOCKAI_OWNER_UID &&

              q.decision?.actor ===
                process.env.STOCKAI_OWNER_UID
            )
          )
        ) {
          return "blocked";
        }

        /* ====================================
           VERIFY ACCEPTED CUSTOMER PRICING
           ==================================== */

        const prices =
          q.decision?.prices ??
          q.lines.map(
            (line) => line.price
          );

        if (
          prices.length !== q.lines.length ||

          !isDeepStrictEqual(
            t.lines,

            q.lines.map(
              (line, i) => ({
                label: line.label,

                price: prices[i]
              })
            )
          ) ||

          (
            q.decision?.total ??
            prices.reduce(
              (sum, n) => sum + n,
              0
            )
          ) !== t.price ||

          (
            q.decision?.monthly ??
            q.monthly
          ) !== t.monthly ||

          b.get("pricing.total") !==
            t.price ||

          b.get("pricing.monthly") !==
            t.monthly ||

          !isDeepStrictEqual(
            b.get("pricing.prices"),
            prices
          )
        ) {
          return "blocked";
        }

        /* ====================================
           VERIFY ORIGINAL PREVIEW PERMISSION

           The preview must have been valid
           when the agreement was accepted.

           Payment confirmation may arrive
           after the preview period expires.
           ==================================== */

        if (
          !v ||

          v.state !== "queued" ||

          v.id !== job ||

          v.owner !== owner ||

          v.project !== project ||

          v.fingerprint !== a.fingerprint ||

          v.version !== t.version ||

          v.digest !== digest ||

          !isDeepStrictEqual(
            v.terms,
            {
              ...t,

              digest
            }
          ) ||

          !Number.isSafeInteger(v.expires) ||

          v.expires !==
            b.get("previewExpires") ||

          !Number.isSafeInteger(r.acceptedAt) ||

          r.acceptedAt >= v.expires ||

          !Number.isSafeInteger(review.createdAt) ||

          review.createdAt > r.acceptedAt ||

          review.createdAt < v.createdAt ||

          !/^[a-f0-9]{40}$/.test(
            review.session
          ) ||

          !Number.isSafeInteger(limit) ||

          limit < 0 ||

          limit > 4 ||

          !Number.isSafeInteger(round) ||

          round < 0 ||

          round > limit ||

          review.previewDigest !== digest ||

          review.previewVersion !== t.version ||

          review.approvedRound !== round ||

          approval?.reviewId !== reviewId ||

          approval.receipt !== receipt ||

          approval.round !== round ||

          approval.approvedAt !==
            review.createdAt ||

          approval.digest !== digest ||

          approval.version !== t.version
        ) {
          return "blocked";
        }

        /* ====================================
           VERIFY EXACT APPROVED WEBSITE BUILD
           ==================================== */

        if (
          b.get("status") !== "completed" ||

          b.get("engine") !== "website" ||

          b.get("previewDigest") !== digest ||

          b.get("finance") !== null ||

          scope?.owner !== owner ||

          scope.project !== project ||

          scope.mode !== "live" ||

          scope.quoteId !== job ||

          scope.delivery !== "demo" ||

          !packageId(original) ||

          (
            b.get("previewReceipt") ??
            original
          ) !== receipt
        ) {
          return "blocked";
        }

        /* ====================================
           VERIFY WEBSITE REVISION HISTORY
           ==================================== */

        const revision =
          deployment.get("revisionId");

        if (round === 0) {
          /* ORIGINAL WEBSITE PREVIEW */

          if (
            receipt !== original ||
            revision !== undefined
          ) {
            return "blocked";
          }
        } else {
          /* CUSTOMER-APPROVED REVISED WEBSITE */

          if (
            receipt === original ||

            typeof revision !== "string" ||

            !/^[a-f0-9]{64}$/.test(revision)
          ) {
            return "blocked";
          }

          const delivery = await tx.get(
            db.doc(
              "coreWebsiteDeliveries/" +
              revision
            )
          );

          /* VERIFY PERMANENT DELIVERY LEDGER */

          if (
            delivery.get("round") !== round ||

            [
              "job",
              "owner",
              "project",
              "mode",
              "receipt",
              "candidateId",
              "digest"
            ].some(
              (field) =>
                delivery.get(field) !==
                deployment.get(field)
            )
          ) {
            return "blocked";
          }
        }

        /* ====================================
           CREATE VERIFIED LIVE PURCHASE

           Preserve revision usage, payment
           reference and approved source.
           ==================================== */

        const now = Date.now();

        if (
          quote.get("breakdown")?.some(
            (item: {
              id: string;
            }) => item.id === "shop"
          )
        ) {
          tx.create(
            db.collection(
              "shopInvitations"
            ).doc(job),

            {
              job,

              owner,

              project,

              reference:
                p.reference,

              due:
                now
            }
          );
        }

        tx.create(
          purchase,
          {
            ownerUid:
              owner,

            quoteId:
              job,

            mode:
              "live",

            status:
              "paid",

            title:
              q.title,

            productType:
              "website",

            revisionsUsed:
              round,

            revisionLimit:
              limit,

            createdAt:
              new Date(now),

            reviewId,

            approvedReceipt:
              receipt,

            digest,

            paymentReference:
              p.reference,

            amount:
              p.amount,

            monthly:
              t.monthly
          }
        );

        /* ====================================
           CONVERT PREVIEW TO PURCHASED BUILD

           Remove the temporary preview access
           markers while preserving the original
           build, generated files, architecture,
           source receipts and revision history.
           ==================================== */

        tx.update(
          build,
          {
            previewDigest:
              FieldValue.delete(),

            previewExpires:
              FieldValue.delete(),

            purchasedAt:
              now,

            approvedReviewId:
              reviewId
          }
        );

        /* ====================================
           PRESERVE ORIGINAL PREVIEW AUDIT RECORD
           ==================================== */

        tx.update(
          permit,
          {
            state:
              "converted",

            convertedAt:
              now,

            reviewId
          }
        );

        /* ====================================
           RELEASE ORIGINAL PREVIEW RESERVATION

           A newer customer preview reservation
           must never be removed by an older
           purchase activation.
           ==================================== */

        if (
          reservation.get("owner") === owner &&

          reservation.get("id") === job &&

          reservation.get("expires") === v.expires
        ) {
          tx.delete(slot);
        }

        return "activated";
      }
    );
  } catch (error) {
    if (error instanceof AccessDenied) {
      return "blocked";
    }

    throw error;
  }
}
