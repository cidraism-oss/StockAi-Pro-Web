import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  source
} from "./websiteRenewals";

import {
  cycle,
  renewalState
} from "./renewalCalendar";

/* ==========================================
   STOCKAI-PRO RENEWAL PAYMENT SETTLEMENT
   ========================================== */

export async function settleRenewal(
  db: Firestore,

  reference: string
) {
  /* ========================================
     VALIDATE RENEWAL PAYMENT REFERENCE
     ======================================== */

  const match =
    /^stockai-renew-([a-f0-9]{64}-\d{4}-\d{2})$/
      .exec(reference);

  if (!match) {
    throw Error(
      "Invalid reference"
    );
  }

  const invoice =
    match[1];

  const id =
    invoice.slice(0, 64);

  const ref = db.doc(
    "coreWebsiteRenewalInvoices/" +
    invoice
  );

  const initial =
    await ref.get();

  if (
    initial.get("reference") !== reference
  ) {
    throw Error(
      "Unknown checkout"
    );
  }

  /* ========================================
     VERIFY LIVE PAYMENT PROVIDER SETTINGS
     ======================================== */

  const key =
    process.env.PAYSTACK_SECRET_KEY;

  if (
    !key?.startsWith("sk_live_")
  ) {
    throw Error(
      "Live verification unavailable"
    );
  }

  /* ========================================
     INDEPENDENT PAYSTACK VERIFICATION
     ======================================== */

  const res = await fetch(
    "https://api.paystack.co/transaction/verify/" +
    reference,

    {
      headers: {
        Authorization:
          "Bearer " + key
      },

      cache:
        "no-store",

      redirect:
        "error",

      signal:
        AbortSignal.timeout(10000)
    }
  );

  if (!res.ok) {
    throw Error(
      "Verification unavailable"
    );
  }

  const result =
    await res.json();

  const p =
    result.data;

  if (
    result.status !== true ||

    p?.status !== "success" ||

    p.reference !== reference ||

    p.domain !== "live" ||

    p.currency !== "ZAR" ||

    typeof p.customer?.email !== "string" ||

    !Number.isSafeInteger(p.amount) ||

    p.amount <= 0
  ) {
    throw Error(
      "Payment unconfirmed"
    );
  }

  /* ========================================
     VALIDATE PROVIDER PAYMENT DATE
     ======================================== */

  const paidAt =
    new Date(p.paid_at);

  if (
    typeof p.paid_at !== "string" ||

    !Number.isFinite(
      paidAt.getTime()
    )
  ) {
    throw Error(
      "Invalid payment date"
    );
  }

  const plan = db.doc(
    "coreWebsiteRenewals/" + id
  );

  const history = db.doc(
    "payments/" + reference
  );

  /* ========================================
     ATOMIC PAYMENT RECONCILIATION
     ======================================== */

  return db.runTransaction(
    async tx => {
      const [
        bill,
        row,
        old
      ] = await tx.getAll(
        ref,
        plan,
        history
      );

      const b =
        bill.data();

      /* ====================================
         VALIDATE ORIGINAL INVOICE
         ==================================== */

      if (
        !b ||

        b.reference !== reference ||

        b.reviewId !== id ||

        b.mode !== "live" ||

        b.currency !== "ZAR" ||

        b.amountCents !== p.amount ||

        !b.email ||

        b.email !==
          p.customer.email
            .trim()
            .toLowerCase()
      ) {
        throw Error(
          "Payment mismatch"
        );
      }

      /* ====================================
         PREVENT DUPLICATE SETTLEMENT
         ==================================== */

      if (
        b.status === "paid" &&

        old.get("reference") === reference &&

        old.get("amountCents") === p.amount &&

        old.get("customerId") === b.owner &&

        old.get("status") === "success"
      ) {
        return "paid";
      }

      /* Verify the original website purchase. */

      const s = await source(
        db,
        tx,
        id
      );

      const c = cycle(
        b.start
      );

      if (
        old.exists ||

        b.status !== "open" ||

        s.owner !== b.owner ||

        s.monthly !== p.amount ||

        s.project !== b.project ||

        s.digest !== b.digest ||

        s.job !== b.job ||

        c.end !== b.end ||

        invoice !==
          id + "-" + c.month ||

        row.get("invoice") !== invoice ||

        row.get("owner") !== s.owner ||

        row.get("start") !== c.start ||

        row.get("digest") !== s.digest
      ) {
        throw Error(
          "Reconciliation required"
        );
      }

      const now =
        Date.now();

      const state =
        renewalState(
          c.end,
          now
        );

      /* ====================================
         RECORD SUBSCRIPTION REVENUE
         ==================================== */

      tx.create(
        history,

        {
          reference,

          customerId:
            s.owner,

          project:
            s.project,

          agreementId:
            s.job,

          productType:
            "website-renewal",

          title:
            "Website hosting " +
            c.month,

          mode:
            "live",

          status:
            "success",

          currency:
            "ZAR",

          provider:
            "paystack",

          amountCents:
            p.amount,

          amount:
            p.amount / 100,

          onceOffCents:
            0,

          paidAt,

          createdAt:
            new Date(now)
        }
      );

      /* ====================================
         MARK RENEWAL INVOICE AS PAID
         ==================================== */

      tx.update(
        ref,

        {
          status:
            "paid",

          paidAt,

          verifiedAt:
            now
        }
      );

      /* ====================================
         ADVANCE SUBSCRIPTION PERIOD
         ==================================== */

      tx.update(
        plan,

        {
          start:
            c.end,

          invoice:
            null,

          paidThroughExclusive:
            c.end,

          next:
            now,

          /*
             A historic payment must not
             restore service beyond the
             month it actually covers.
          */

          suspended:
            now >= c.end,

          state:
            state === "current"
              ? "current"
              : "recheck",

          lastReference:
            reference
        }
      );

      return "paid";
    }
  );
}
