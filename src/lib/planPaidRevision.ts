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
  revisionPolicy
} from "./revisionPolicy";

import {
  eligibleForRevisionPlanning
} from "./revisionEligibility";

import {
  liveQuote
} from "./liveRevisionQuote";

export async function planPaidRevision(
  db: Firestore,

  key: string
) {
  if (
    !fingerprint(key)
  ) {
    throw Error(
      "Invalid plan key"
    );
  }

  return db.runTransaction(
    async tx => {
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

      if (
        q.key !== key ||

        q.executionAuthorised !==
          false ||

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
        "stockai-revision-" +
        key;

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

      if (
        flags.get("core") !==
          true ||

        flags.get("website") !==
          true
      ) {
        return "skipped";
      }

      const r =
        row.data();

      const p =
        payment.data();

      if (
        !r ||

        !p ||

        !eligibleForRevisionPlanning(
          {
            owner,

            project,

            job,

            key
          },

          {
            owner:
              r.owner,

            project:
              r.project,

            job:
              r.job,

            key:
              r.key,

            state:
              r.state,

            paymentStatus:
              r.paymentStatus,

            executionAuthorised:
              r.executionAuthorised
          }
        ) ||

        r.review !== review ||

        r.reference !==
          reference ||

        r.invoiceNumber !==
          invoiceNumber ||

        invoice.get("number") !==
          invoiceNumber ||

        invoice.get("owner") !==
          owner ||

        invoice.get("project") !==
          project ||

        invoice.get("reference") !==
          reference ||

        invoice.get("currency") !==
          "ZAR" ||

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

      const quote =
        liveQuote(
          agreement.get(
            "terms.pages"
          ),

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

      const decision =
        inspect(
          quote.note,

          rules
        ).action;

      if (
        decision !== "allow"
      ) {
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

      const {
        entries,

        productionDigest,

        receipt
      } = await paidSource(
        db,

        tx,

        q
      );

      const scope =
        revisionPolicy(
          quote,

          entries
        );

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
