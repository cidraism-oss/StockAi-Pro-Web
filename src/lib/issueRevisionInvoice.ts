import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  invoicePdf
} from "./websiteInvoice";

import {
  digest
} from "./knowledgePrivacy";

import {
  liveQuote
} from "./liveRevisionQuote";

import {
  revisionInvoiceData
} from "./revisionInvoiceData";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   AUTOMATED REVISION INVOICE PROCESSING
   ========================================== */

export async function issueRevisionInvoice(
  db: Firestore,

  id: string,

  owner?: string
) {
  if (
    !/^[a-f0-9]{64}$/.test(id)
  ) {
    throw Error();
  }

  const ref = db.doc(
    "liveRevisionRequests/" + id
  );

  const seq = db.doc(
    "coreServiceState/websiteInvoiceSequence"
  );

  return db.runTransaction(
    async tx => {
      /* ====================================
         LOAD VERIFIED REVISION REQUEST
         ==================================== */

      const r = (
        await tx.get(ref)
      ).data();

      if (
        !r ||

        (
          owner !== undefined &&
          r.owner !== owner
        ) ||

        r.state !== "paid" ||

        r.paymentStatus !== "verified" ||

        r.executionAuthorised !== false ||

        !/^brief-[a-f0-9]{64}$/.test(
          r.job
        ) ||

        !/^[a-f0-9]{64}$/.test(
          r.key
        ) ||

        r.reference !==
          "stockai-revision-" + r.key ||

        digest([
          r.owner,

          r.project,

          r.review
        ]) !== id
      ) {
        throw Error();
      }

      /* ====================================
         PREVENT DUPLICATE INVOICES
         ==================================== */

      const invoice = db.doc(
        "revisionInvoices/" + r.key
      );

      const old =
        await tx.get(invoice);

      if (old.exists) {
        if (
          old.get("owner") !== r.owner ||

          old.get("reference") !==
            r.reference ||

          old.get("number") !==
            r.invoiceNumber
        ) {
          throw Error();
        }

        return false;
      }

      /* ====================================
         LOAD BILLING AND PAYMENT RECORDS
         ==================================== */

      const [
        bill,

        payment,

        agreement,

        settings,

        customer,

        counter
      ] = await tx.getAll(
        db.doc(
          "revisionCheckouts/" +
          r.reference
        ),

        db.doc(
          "payments/" +
          r.reference
        ),

        db.doc(
          "coreAgreements/" +
          r.job
        ),

        db.doc(
          "settings/websiteBilling"
        ),

        db.doc(
          "customers/" +
          r.owner
        ),

        seq
      );

      const b =
        bill.data();

      const p =
        payment.data();

      /* ====================================
         REGENERATE APPROVED QUOTATION
         ==================================== */

      const q = liveQuote(
        agreement.get("terms.pages"),

        r.quote.pages,

        r.quote.note
      );

      /* ====================================
         RECONCILE COMMERCIAL TRANSACTION
         ==================================== */

      if (
        !b ||

        !p ||

        agreement.get("owner") !==
          r.owner ||

        b.owner !== r.owner ||

        b.state !== "paid" ||

        b.job !== r.job ||

        b.review !== r.review ||

        b.project !== r.project ||

        b.reference !== r.reference ||

        b.key !== r.key ||

        !b.source ||

        b.amount !== q.totalCents ||

        r.quote.totalCents !==
          q.totalCents ||

        digest([
          r.owner,

          r.project,

          r.review,

          r.job,

          b.source,

          r.version,

          q
        ]) !== r.key ||

        p.customerId !== r.owner ||

        p.project !== r.project ||

        p.agreementId !== r.job ||

        p.reference !== r.reference ||

        p.productType !==
          "website-revision" ||

        p.provider !== "paystack" ||

        p.mode !== "live" ||

        p.status !== "success" ||

        p.currency !== "ZAR" ||

        p.amountCents !== q.totalCents
      ) {
        throw Error(
          "Payment mismatch"
        );
      }

      /* ====================================
         VALIDATE PAYMENT DATE
         ==================================== */

      const paidAt =
        p.paidAt?.toMillis();

      const issuedAt =
        Date.now();

      const next =
        (
          counter.exists

            ? counter.get("last")

            : 0
        ) + 1;

      if (
        !Number.isSafeInteger(next) ||

        next < 1 ||

        !Number.isSafeInteger(paidAt) ||

        paidAt < 1 ||

        paidAt > issuedAt ||

        paidAt !==
          r.paidAt?.toMillis()
      ) {
        throw Error();
      }

      /* ====================================
         ALLOCATE UNIQUE INVOICE NUMBER
         ==================================== */

      const number =
        "WEB-" +

        String(next).padStart(
          8,

          "0"
        );

      /* ====================================
         PREPARE INVOICE DATA
         ==================================== */

      const data = {
        number,

        issuedAt,

        paidAt,

        reference:
          r.reference,

        ...revisionInvoiceData(
          settings.data()!,

          customer.data()!,

          b.email,

          q.pages,

          q.totalCents
        )
      };

      /* ====================================
         GENERATE PDF INVOICE
         ==================================== */

      const pdf =
        invoicePdf(data);

      const eventId =
        "revision-" + r.key;

      /* ====================================
         CREATE VERIFIED FINANCIAL EVENT
         ==================================== */

      tx.create(
        db.doc(
          "financeBooks/stockai/verifiedEvents/" +
          eventId
        ),

        {
          provider:
            "paystack",

          reference:
            r.reference,

          kind:
            "charge",

          product:
            "website",

          mode:
            "live",

          status:
            "success",

          currency:
            "ZAR",

          verified:
            true,

          cents:
            data.total,

          vatCents:
            data.vat ?? 0,

          taxMode:
            settings.get("taxMode"),

          taxReviewed:
            false,

          reviewStatus:
            "pending",

          at:
            paidAt,

          invoiceNumber:
            number,

          invoicePath:
            invoice.path,

          agreementId:
            r.job
        }
      );

      /* ====================================
         STORE PERMANENT CUSTOMER INVOICE
         ==================================== */

      tx.create(
        invoice,

        {
          ...data,

          pdf,

          owner:
            r.owner,

          project:
            r.project,

          currency:
            "ZAR",

          taxMode:
            settings.get("taxMode"),

          financeEventId:
            eventId
        }
      );

      /* ====================================
         QUEUE PAID REVISION FOR PLANNING
         ==================================== */

      tx.create(
        db.doc(
          "revisionPlanningQueue/" +
          r.key
        ),

        {
          requestId:
            id,

          owner:
            r.owner,

          project:
            r.project,

          review:
            r.review,

          job:
            r.job,

          source:
            b.source,

          invoiceNumber:
            number,

          key:
            r.key,

          state:
            "pending_validation",

          executionAuthorised:
            false,

          createdAt:
            issuedAt
        }
      );

      /* ====================================
         UPDATE SHARED INVOICE SEQUENCE
         ==================================== */

      tx.set(
        seq,

        {
          last:
            next,

          updated:
            issuedAt
        }
      );

      /* ====================================
         RECORD INVOICE COMPLETION
         ==================================== */

      tx.update(
        ref,

        {
          invoiceNumber:
            number,

          invoicedAt:
            issuedAt
        }
      );

      return true;
    }
  );
}
