import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  digest,
  fingerprint
} from "./knowledgePrivacy";

import {
  inspect,
  type Rule
} from "./buildGuard";

import {
  paidSource
} from "./paidRevisionSource";

import {
  paidScope
} from "./paidRevisionScope";

import {
  liveQuote
} from "./liveRevisionQuote";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   PAID REVISION DEVELOPMENT PLANNER
   ========================================== */

export async function planPaidRevision(
  db: Firestore,

  key: string
) {
  if (!fingerprint(key)) {
    throw Error();
  }

  return db.runTransaction(
    async tx => {
      /* ====================================
         LOAD DEVELOPMENT QUEUE ENTRY
         ==================================== */

      const queue = db.doc(
        "revisionPlanningQueue/" +
        key
      );

      const q = (
        await tx.get(queue)
      ).data();

      if (
        !q ||

        q.state !==
          "pending_validation"
      ) {
        return "skipped";
      }

      const {
        owner,

        project,

        review,

        job,

        source,

        requestId,

        invoiceNumber
      } = q;

      /* ====================================
         VERIFY DEVELOPMENT QUEUE IDENTITY
         ==================================== */

      if (
        q.key !== key ||

        q.executionAuthorised !== false ||

        !fingerprint(review) ||

        !/^brief-[a-f0-9]{64}$/.test(
          job
        ) ||

        requestId !==
          digest([
            owner,

            project,

            review
          ]) ||

        !/^WEB-\d{8,}$/.test(
          invoiceNumber
        )
      ) {
        throw Error(
          "Invalid queue"
        );
      }

      const reference =
        "stockai-revision-" + key;

      /* ====================================
         LOAD VERIFIED COMMERCIAL RECORDS
         ==================================== */

      const [
        row,

        invoice,

        payment,

        agreement,

        guard,

        flags
      ] = await tx.getAll(
        db.doc(
          "liveRevisionRequests/" +
          requestId
        ),

        db.doc(
          "revisionInvoices/" +
          key
        ),

        db.doc(
          "payments/" +
          reference
        ),

        db.doc(
          "coreAgreements/" +
          job
        ),

        db.doc(
          "settings/buildGuard"
        ),

        db.doc(
          "settings/coreEngines"
        )
      );

      /* ====================================
         CHECK ENGINE OPERATING SWITCHES
         ==================================== */

      if (
        flags.get("core") !== true ||

        flags.get("website") !== true
      ) {
        return "skipped";
      }

      const r =
        row.data();

      const p =
        payment.data();

      /* ====================================
         VERIFY REQUEST, INVOICE AND PAYMENT
         ==================================== */

      if (
        !r ||

        !p ||

        r.owner !== owner ||

        r.project !== project ||

        r.job !== job ||

        r.review !== review ||

        r.key !== key ||

        r.state !== "paid" ||

        r.paymentStatus !==
          "verified" ||

        r.executionAuthorised !== false ||

        r.reference !== reference ||

        r.invoiceNumber !==
          invoiceNumber ||

        invoice.get("number") !==
          invoiceNumber ||

        invoice.get("owner") !== owner ||

        invoice.get("project") !== project ||

        invoice.get("reference") !==
          reference ||

        invoice.get("currency") !== "ZAR" ||

        p.customerId !== owner ||

        p.project !== project ||

        p.agreementId !== job ||

        p.reference !== reference ||

        p.mode !== "live" ||

        p.status !== "success" ||

        p.currency !== "ZAR" ||

        p.provider !== "paystack" ||

        p.productType !==
          "website-revision"
      ) {
        throw Error(
          "Payment mismatch"
        );
      }

      /* ====================================
         REGENERATE THE CUSTOMER QUOTE
         ==================================== */

      const quote = liveQuote(
        agreement.get("terms.pages"),

        r.quote.pages,

        r.quote.note
      );

      if (
        p.amountCents !==
          quote.totalCents ||

        invoice.get("total") !==
          quote.totalCents ||

        digest([
          owner,

          project,

          review,

          job,

          source,

          r.version,

          quote
        ]) !== key
      ) {
        throw Error(
          "Quote changed"
        );
      }

      /* ====================================
         LOAD CURRENT CONTENT RESTRICTIONS
         ==================================== */

      const rules =
        guard.get("rules") ?? [];

      if (
        !Array.isArray(rules) ||

        rules.some(
          (v: Rule) =>
            typeof v?.phrase !==
              "string" ||

            !v.phrase.trim() ||

            ![
              "review",
              "block"
            ].includes(v.action)
        )
      ) {
        throw Error(
          "Invalid policy"
        );
      }

      /* ====================================
         SCREEN CUSTOMER INSTRUCTIONS
         ==================================== */

      const decision = inspect(
        quote.note,

        rules
      ).action;

      if (decision !== "allow") {
        const state =
          decision === "block"

            ? "blocked"

            : "review";

        tx.update(
          queue,

          {
            state,

            reason:
              "content_policy",

            checkedAt:
              Date.now()
          }
        );

        return state;
      }

      /* ====================================
         VERIFY CURRENT PRODUCTION SOURCE
         ==================================== */

      const {
        entries,

        productionDigest,

        receipt
      } = await paidSource(
        db,

        tx,

        q
      );

      /* ====================================
         IDENTIFY AFFECTED WEBSITE FILES
         ==================================== */

      const scope = paidScope(
        quote.pages,

        quote.note,

        entries
      );

      /* ====================================
         PREPARE DEVELOPMENT PLAN
         ==================================== */

      const plan = {
        owner,

        project,

        job,

        review,

        source,

        productionDigest,

        receipt,

        key,

        requestId,

        invoiceNumber,

        policyDigest:
          digest(rules),

        noteDigest:
          digest(quote.note),

        ...scope,

        executionAuthorised:
          false,

        deploymentAuthorised:
          false
      };

      /* ====================================
         PROTECT DEVELOPMENT PLAN INTEGRITY
         ==================================== */

      const planDigest =
        digest(plan);

      const checkedAt =
        Date.now();

      tx.create(
        db.doc(
          "paidRevisionPlans/" +
          key
        ),

        {
          ...plan,

          planDigest,

          checkedAt
        }
      );

      /* ====================================
         UPDATE DEVELOPMENT QUEUE
         ==================================== */

      tx.update(
        queue,

        {
          state:
            scope.state,

          reason:
            scope.reason,

          planDigest,

          checkedAt
        }
      );

      return scope.state;
    }
  );
}
