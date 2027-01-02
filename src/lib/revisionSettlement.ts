import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  digest
} from "./knowledgePrivacy";

import {
  gateway,
  paidDate
} from "./revisionGateway";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   REVISION PAYMENT SETTLEMENT
   ========================================== */

export async function settleRevision(
  db: Firestore,

  uid: string,

  reference: string
) {
  /* ========================================
     VALIDATE PAYMENT REFERENCE
     ======================================== */

  if (
    !/^stockai-revision-[a-f0-9]{64}$/.test(
      reference
    )
  ) {
    throw Error();
  }

  const bill = db.doc(
    "revisionCheckouts/" +
    reference
  );

  const history = db.doc(
    "payments/" +
    reference
  );

  /* ========================================
     CONFIRM CUSTOMER OWNERSHIP
     ======================================== */

  const initial =
    await bill.get();

  if (
    initial.get("owner") !== uid
  ) {
    throw Error();
  }

  /* ========================================
     VERIFY PAYMENT WITH PAYSTACK
     ======================================== */

  const p =
    initial.get("state") === "paid"

      ? null

      : await gateway(reference);

  /* ========================================
     ATOMIC PAYMENT SETTLEMENT
     ======================================== */

  return db.runTransaction(
    async tx => {
      const [
        snapshot,
        existing
      ] = await tx.getAll(
        bill,

        history
      );

      const b =
        snapshot.data();

      if (
        !b ||

        b.owner !== uid ||

        b.reference !== reference ||

        "stockai-revision-" + b.key !==
          reference
      ) {
        throw Error();
      }

      /* ====================================
         RECOGNISE PREVIOUS SETTLEMENT
         ==================================== */

      if (
        b.state === "paid" &&

        existing.get("customerId") === uid &&

        existing.get("reference") ===
          reference &&

        existing.get("amountCents") ===
          b.amount &&

        existing.get("status") ===
          "success"
      ) {
        return {
          paid: true
        };
      }

      /* ====================================
         PREVENT DUPLICATE PAYMENT RECORDS
         ==================================== */

      if (
        existing.exists ||

        ![
          "open",
          "initializing"
        ].includes(b.state)
      ) {
        throw Error();
      }

      const paidAt = paidDate(
        p,

        reference,

        b.email,

        b.amount
      );

      /* ====================================
         LOAD ORIGINAL REVISION REQUEST
         ==================================== */

      const ref = db.doc(
        "liveRevisionRequests/" +

        digest([
          uid,

          b.project,

          b.review
        ])
      );

      const r = (
        await tx.get(ref)
      ).data();

      /* ====================================
         RECONCILE CUSTOMER REQUEST
         ==================================== */

      if (
        !r ||

        r.owner !== uid ||

        r.job !== b.job ||

        r.review !== b.review ||

        r.project !== b.project ||

        r.reference !== reference ||

        r.key !== b.key ||

        r.state !== "checkout" ||

        r.paymentStatus !== "unpaid" ||

        r.quote.totalCents !== b.amount ||

        r.executionAuthorised !== false
      ) {
        throw Error();
      }

      const now = Date.now();

      /* ====================================
         CREATE CUSTOMER PAYMENT HISTORY
         ==================================== */

      tx.create(
        history,

        {
          customerId:
            uid,

          reference,

          project:
            b.project,

          agreementId:
            b.job,

          productType:
            "website-revision",

          title:
            "Website revision",

          mode:
            "live",

          status:
            "success",

          provider:
            "paystack",

          currency:
            "ZAR",

          amountCents:
            b.amount,

          amount:
            b.amount / 100,

          onceOffCents:
            b.amount,

          paidAt,

          createdAt:
            new Date(now)
        }
      );

      /* ====================================
         CLOSE PAYMENT SESSION
         ==================================== */

      tx.update(
        bill,

        {
          state:
            "paid",

          verifiedAt:
            now,

          url:
            null
        }
      );

      /* ====================================
         CONFIRM REVISION PAYMENT
         ==================================== */

      tx.update(
        ref,

        {
          state:
            "paid",

          paymentStatus:
            "verified",

          paidAt,

          executionAuthorised:
            false
        }
      );

      return {
        paid: true
      };
    }
  );
}
