import "server-only";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  cycle,
  firstCycle,
  renewalState,
  domainReminder
} from "./renewalCalendar";

/* ==========================================
   STOCKAI-PRO WEBSITE RENEWAL ENGINE
   ========================================== */

export function validReview(
  id: string
) {
  return /^[a-f0-9]{64}$/.test(id);
}

/* ==========================================
   VERIFY ORIGINAL WEBSITE PURCHASE
   ========================================== */

export async function source(
  db: Firestore,

  tx: Transaction,

  id: string
) {
  if (!validReview(id)) {
    throw Error(
      "Invalid review"
    );
  }

  const [
    live,
    review
  ] = await tx.getAll(
    db.doc(
      "coreWebsiteLive/" + id
    ),

    db.doc(
      "coreWebsiteReviews/" + id
    )
  );

  const v = review.data();

  const first =
    live.get("firstLiveAt");

  /* ========================================
     VERIFY PREVIOUS LIVE ACTIVATION
     ======================================== */

  if (
    !v ||

    v.mode !== "live" ||

    v.state !== "approved" ||

    live.get("reviewId") !== id ||

    !Number.isSafeInteger(first) ||

    first <= 0 ||

    first > Date.now() ||

    !/^brief-[a-f0-9]{64}$/.test(v.job) ||

    !/^project-[a-f0-9]{64}$/.test(v.project)
  ) {
    throw Error(
      "Unverified launch"
    );
  }

  const {
    owner,
    job,
    project
  } = v;

  /* ========================================
     RETRIEVE AUTHORITATIVE BILLING RECORDS
     ======================================== */

  const [
    agreement,
    payment,
    purchase,
    registration
  ] = await tx.getAll(
    db.doc(
      "coreAgreements/" + job
    ),

    db.doc(
      "coreWebsitePayments/" + job
    ),

    db.doc(
      "appBuilderPurchases/" + project
    ),

    db.doc(
      "coreDomainRegistrations/" + job
    )
  );

  const a = agreement.data();

  const p = payment.data();

  const b = purchase.data();

  const t = a?.terms;

  /* ========================================
     CROSS-CHECK CUSTOMER AND COMMERCIAL DATA
     ======================================== */

  if (
    !a ||

    !p ||

    !b ||

    !owner ||

    a.owner !== owner ||

    a.approval?.reviewId !== id ||

    a.approval.receipt !== v.receipt ||

    a.paymentStatus !== "verified" ||

    !a.paymentReference ||

    a.paymentReference !== p.reference ||

    p.mode !== "live" ||

    p.state !== "verified" ||

    p.uid !== owner ||

    p.id !== job ||

    p.project !== project ||

    p.digest !== a.digest ||

    t?.id !== job ||

    t.mode !== "live" ||

    t.engine !== "website" ||

    t.currency !== "ZAR" ||

    t.price !== p.amount ||

    !Number.isSafeInteger(t.monthly) ||

    t.monthly < 0 ||

    a.receipt?.monthly !== t.monthly ||

    a.receipt.project !== project ||

    b.ownerUid !== owner ||

    b.quoteId !== job ||

    b.reviewId !== id ||

    b.mode !== "live" ||

    b.productType !== "website" ||

    b.status !== "paid" ||

    b.paymentReference !== p.reference ||

    b.monthly !== t.monthly ||

    b.digest !== a.digest
  ) {
    throw Error(
      "Purchase mismatch"
    );
  }

  /* ========================================
     VERIFY MANAGED DOMAIN REGISTRATION
     ======================================== */

  const d = registration.data();

  const expiry =
    d?.status === "registered" &&

    d.owner === owner &&

    d.job === job &&

    d.reference === p.reference &&

    d.registration?.host ===
      t.registration?.host

      ? d.expiresAtMs

      : null;

  return {
    owner,

    job,

    project,

    first,

    monthly:
      t.monthly,

    digest:
      a.digest,

    host:
      t.registration?.host ?? null,

    expiry:
      expiry ?? null
  };
}

/* ==========================================
   SYNCHRONISE WEBSITE SUBSCRIPTION
   ========================================== */

export async function syncRenewal(
  db: Firestore,

  id: string
) {
  if (!validReview(id)) {
    throw Error(
      "Invalid review"
    );
  }

  const root = db.doc(
    "coreWebsiteRenewals/" + id
  );

  return db.runTransaction(
    async tx => {
      const [
        cfg,
        row
      ] = await tx.getAll(
        db.doc(
          "settings/coreEngines"
        ),

        root
      );

      /* ====================================
         GLOBAL RENEWAL ACTIVATION SWITCH
         ==================================== */

      if (
        cfg.get("websiteRenewals") !== true
      ) {
        return "off";
      }

      /* Individual customer billing pause. */

      if (
        row.get("paused") === true
      ) {
        tx.update(
          root,

          {
            next:
              Date.now() + 86400000
          }
        );

        return "off";
      }

      const s = await source(
        db,
        tx,
        id
      );

      const now = Date.now();

      /* ====================================
         PROTECT EXISTING SUBSCRIPTION TERMS
         ==================================== */

      if (
        row.exists &&

        (
          row.get("owner") !== s.owner ||

          row.get("digest") !== s.digest ||

          row.get("monthly") !== s.monthly ||

          row.get("project") !== s.project
        )
      ) {
        throw Error(
          "Plan changed"
        );
      }

      /*
         Existing plans retain their current
         billing month.

         New enrolments begin prospectively
         without creating historical invoices.
      */

      const c = row.exists
        ? cycle(
            row.get("start")
          )
        : firstCycle(now);

      const state =
        s.monthly === 0
          ? "free"

          : renewalState(
              c.start,
              now
            );

      /* ====================================
         DETERMINISTIC MONTHLY INVOICE ID
         ==================================== */

      const invoice =
        id + "-" + c.month;

      const ref = db.doc(
        "coreWebsiteRenewalInvoices/" +
        invoice
      );

      const bill =
        await tx.get(ref);

      /* ====================================
         PROTECT EXISTING INVOICE RECORDS
         ==================================== */

      if (
        bill.exists &&

        (
          bill.get("reviewId") !== id ||

          bill.get("owner") !== s.owner ||

          bill.get("amountCents") !==
            s.monthly ||

          bill.get("start") !== c.start ||

          bill.get("status") !== "open"
        )
      ) {
        throw Error(
          "Check invoice"
        );
      }

      /* ====================================
         DOMAIN RENEWAL STATUS
         ==================================== */

      const domain =
        s.host
          ? domainReminder(
              s.expiry,
              now
            )

          : "unmanaged";

      const issue = [
        "due",
        "overdue",
        "review"
      ].includes(state);

      /* ====================================
         CREATE MONTHLY SERVICE INVOICE
         ==================================== */

      if (
        issue &&
        !bill.exists
      ) {
        tx.create(
          ref,

          {
            reviewId:
              id,

            owner:
              s.owner,

            project:
              s.project,

            job:
              s.job,

            digest:
              s.digest,

            amountCents:
              s.monthly,

            currency:
              "ZAR",

            mode:
              "live",

            start:
              c.start,

            end:
              c.end,

            dueBefore:
              c.start,

            status:
              "open",

            createdAt:
              now
          }
        );
      }

      /* ====================================
         PREPARE CUSTOMER NOTIFICATIONS
         ==================================== */

      const notice = (
        key: string,

        reason: string
      ) =>
        tx.set(
          db.doc(
            "coreWebsiteRenewalNotices/" +
            key
          ),

          {
            reviewId:
              id,

            owner:
              s.owner,

            reason,

            createdAt:
              now,

            status:
              "queued"
          },

          {
            merge: true
          }
        );

      /* Monthly account notifications. */

      if (
        issue &&
        row.get("state") !== state
      ) {
        notice(
          invoice + "-" + state,

          state
        );
      }

      /* Managed domain notifications. */

      if (
        s.host &&

        domain !== "current" &&

        (
          row.get("domain") !== domain ||

          row.get("expiry") !== s.expiry
        )
      ) {
        notice(
          id +
          "-domain-" +
          (s.expiry ?? 0) +
          "-" +
          domain,

          domain
        );
      }

      /* ====================================
         CALCULATE NEXT REQUIRED CHECK
         ==================================== */

      const next = Math.min(
        now + 86400000,

        state === "current"
          ? c.issue

          : state === "due"
            ? c.start

            : state === "overdue"
              ? c.end

              : Infinity
      );

      /* ====================================
         SAVE BILLING AND ACCESS STATUS
         ==================================== */

      tx.set(
        root,

        {
          ...s,

          reviewId:
            id,

          state,

          domain,

          start:
            c.start,

          invoice:
            issue
              ? invoice
              : null,

          suspended:
            state === "overdue" ||
            state === "review",

          next,

          checkedAt:
            now
        },

        {
          merge: true
        }
      );

      return state;
    }
  );
}
