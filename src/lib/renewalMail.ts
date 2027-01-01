import "server-only";

import {
  createHash,
  randomUUID
} from "node:crypto";

import {
  getApp
} from "firebase-admin/app";

import {
  getAuth
} from "firebase-admin/auth";

import type {
  Firestore,
  DocumentData
} from "firebase-admin/firestore";

import {
  cycle,
  domainReminder,
  renewalState
} from "./renewalCalendar";

import {
  source,
  validReview
} from "./websiteRenewals";

/* ==========================================
   STOCKAI-PRO RENEWAL NOTIFICATIONS
   ========================================== */

const day = (
  ms: number
) =>
  new Date(
    ms + 7200000
  ).toISOString().slice(0, 10);

/* ==========================================
   VALIDATE AND GENERATE NOTIFICATION
   ========================================== */

export function message(
  key: string,

  n: DocumentData,

  a: DocumentData,

  b: DocumentData | undefined,

  now: number
) {
  const id =
    n.reviewId;

  const reason =
    n.reason;

  if (
    a.reviewId !== id ||

    n.owner !== a.owner
  ) {
    return null;
  }

  /* ========================================
     MONTHLY HOSTING PAYMENT REMINDERS
     ======================================== */

  if (
    [
      "due",
      "overdue",
      "review"
    ].includes(reason)
  ) {
    const c = cycle(a.start);

    const invoice =
      id + "-" + c.month;

    /*
       Suppress stale invoices, paid invoices
       and mismatched payment obligations.
    */

    if (
      key !== invoice + "-" + reason ||

      a.invoice !== invoice ||

      a.state !== reason ||

      renewalState(
        a.start,
        now
      ) !== reason ||

      !b ||

      b.status !== "open" ||

      b.reviewId !== id ||

      b.owner !== a.owner ||

      b.job !== a.job ||

      b.project !== a.project ||

      b.digest !== a.digest ||

      b.start !== c.start ||

      b.end !== c.end ||

      b.dueBefore !== c.start ||

      b.currency !== "ZAR" ||

      b.mode !== "live" ||

      !Number.isSafeInteger(a.monthly) ||

      a.monthly <= 0 ||

      b.amountCents !== a.monthly
    ) {
      return null;
    }

    const title =
      reason === "due"

        ? "Hosting payment due"

        : reason === "overdue"

          ? "Hosting payment overdue"

          : "Hosting account review";

    const action =
      reason === "review"

        ? "Contact support about this period."

        : "Open Website subscriptions to check payment status before paying.";

    return {
      title,

      text: [
        "Website project " +
          a.project,

        "Hosting month " +
          c.month,

        "Amount R" +
          (a.monthly / 100).toFixed(2),

        "Deadline " +
          day(c.start - 1) +
          " at the end of the day SAST.",

        action
      ].join("\n")
    };
  }

  /* ========================================
     DOMAIN REGISTRATION REMINDERS
     ======================================== */

  if (
    !a.host ||

    ![
      "check-expiry",
      "30-days",
      "7-days",
      "expired"
    ].includes(reason) ||

    key !==
      id +
      "-domain-" +
      (a.expiry ?? 0) +
      "-" +
      reason ||

    domainReminder(
      a.expiry,
      now
    ) !== reason
  ) {
    return null;
  }

  const title =
    reason === "check-expiry"

      ? "Confirm domain expiry"

      : reason === "expired"

        ? "Domain expiry date reached"

        : reason === "7-days"

          ? "Domain expires within seven days"

          : "Domain expires within 30 days";

  return {
    title,

    text: [
      a.host,

      reason === "check-expiry"

        ? "The expiry date is unconfirmed."

        : "Recorded expiry date " +
          day(a.expiry) +
          " SAST.",

      "Contact support to confirm renewal. This reminder does not renew or charge your domain."
    ].join("\n")
  };
}

/* ==========================================
   PROCESS QUEUED CUSTOMER NOTIFICATION
   ========================================== */

export async function processNotice(
  db: Firestore,

  key: string
) {
  const ref = db
    .collection(
      "coreWebsiteRenewalNotices"
    )
    .doc(key);

  const claim =
    randomUUID();

  /* ========================================
     CLAIM NOTIFICATION FOR DELIVERY
     ======================================== */

  const job = await db.runTransaction(
    async tx => {
      const [
        cfg,
        row
      ] = await tx.getAll(
        db.doc(
          "settings/coreEngines"
        ),

        ref
      );

      const n = row.data();

      const now = Date.now();

      if (
        cfg.get("websiteRenewals") !== true ||

        cfg.get("websiteRenewalMail") !== true ||

        !n ||

        !(
          n.status === "queued" ||

          (
            n.status === "sending" &&

            n.retryAt <= now
          )
        )
      ) {
        return null;
      }

      /* ====================================
         LIMIT UNCERTAIN DELIVERY RETRIES
         ==================================== */

      if (
        !validReview(n.reviewId) ||

        !n.owner ||

        (n.attempts ?? 0) >= 6 ||

        (
          n.first &&

          now - n.first >=
            23 * 3600000
        )
      ) {
        tx.update(
          ref,

          {
            status:
              "review"
          }
        );

        return null;
      }

      const attempts =
        (n.attempts ?? 0) + 1;

      tx.update(
        ref,

        {
          claim,

          status:
            "sending",

          attempts,

          first:
            n.first ?? now,

          retryAt:
            now +

            Math.min(
              3600000,

              120000 *
                2 ** (attempts - 1)
            )
        }
      );

      return n;
    }
  );

  if (!job) {
    return "skipped";
  }

  /* ========================================
     RETRIEVE VERIFIED CUSTOMER EMAIL
     ======================================== */

  const u = await getAuth(
    getApp("stockai-web")
  ).getUser(job.owner);

  const from =
    process.env.RESEND_FROM;

  const secret =
    process.env.RESEND_API_KEY;

  const url = new URL(
    process.env.STOCKAI_PAYMENT_ORIGIN || ""
  );

  if (
    !from ||

    !secret ||

    url.protocol !== "https:" ||

    url.username ||

    url.password ||

    url.pathname !== "/" ||

    url.search ||

    url.hash
  ) {
    throw Error(
      "Mail settings"
    );
  }

  /* ========================================
     RECHECK BILLING BEFORE EMAIL DELIVERY
     ======================================== */

  const body = await db.runTransaction(
    async tx => {
      const id =
        job.reviewId;

      const [
        cfg,
        row,
        plan
      ] = await tx.getAll(
        db.doc(
          "settings/coreEngines"
        ),

        ref,

        db.doc(
          "coreWebsiteRenewals/" + id
        )
      );

      const n = row.data();

      const a = plan.data();

      if (
        !n ||

        n.claim !== claim ||

        n.status !== "sending"
      ) {
        return null;
      }

      if (
        cfg.get("websiteRenewals") !== true ||

        cfg.get("websiteRenewalMail") !== true
      ) {
        return null;
      }

      if (
        !a ||

        a.owner !== u.uid ||

        n.owner !== u.uid ||

        u.disabled ||

        !u.emailVerified ||

        !u.email ||

        a.paused === true
      ) {
        tx.update(
          ref,

          {
            status:
              "review"
          }
        );

        return null;
      }

      /* Verify the original purchase. */

      const s = await source(
        db,
        tx,
        id
      );

      if (
        s.owner !== a.owner ||

        s.digest !== a.digest ||

        s.project !== a.project ||

        s.job !== a.job ||

        s.monthly !== a.monthly
      ) {
        throw Error(
          "Check purchase"
        );
      }

      const bill =
        a.invoice

          ? (
              await tx.get(
                db.doc(
                  "coreWebsiteRenewalInvoices/" +
                  a.invoice
                )
              )
            ).data()

          : undefined;

      const m = message(
        key,

        n,

        {
          ...a,

          host:
            s.host,

          expiry:
            s.expiry
        },

        bill,

        Date.now()
      );

      /* ====================================
         SUPPRESS OBSOLETE NOTIFICATIONS
         ==================================== */

      if (!m) {
        tx.update(
          ref,

          {
            status:
              "obsolete"
          }
        );

        return null;
      }

      /* ====================================
         PREPARE CUSTOMER EMAIL
         ==================================== */

      const payload = JSON.stringify({
        from,

        to: [
          u.email
        ],

        subject:
          "StockAI-Pro | " + m.title,

        text:
          m.text +

          "\n\nCustomer portal\n" +

          url.origin +

          "/customer-portal" +

          "\nNever share your verification code."
      });

      /*
         Keep retries bound to the same
         recipient and message content.
      */

      const hash = createHash(
        "sha256"
      )
        .update(payload)
        .digest("hex");

      if (
        n.hash &&

        hash !== n.hash
      ) {
        tx.update(
          ref,

          {
            status:
              "review"
          }
        );

        return null;
      }

      tx.update(
        ref,

        {
          hash
        }
      );

      return payload;
    }
  );

  if (!body) {
    return "skipped";
  }

  /* ========================================
     DELIVER THROUGH RESEND
     ======================================== */

  const res = await fetch(
    "https://api.resend.com/emails",

    {
      method:
        "POST",

      body,

      redirect:
        "error",

      signal:
        AbortSignal.timeout(8000),

      headers: {
        Authorization:
          "Bearer " + secret,

        "Content-Type":
          "application/json",

        "Idempotency-Key":
          "website-renewal/" + key
      }
    }
  );

  if (!res.ok) {
    throw Error(
      "Email unconfirmed"
    );
  }

  const data =
    await res.json();

  if (
    typeof data.id !== "string" ||

    !data.id
  ) {
    throw Error(
      "Missing receipt"
    );
  }

  /* ========================================
     RECORD PROVIDER ACCEPTANCE
     ======================================== */

  await db.runTransaction(
    async tx => {
      const row =
        await tx.get(ref);

      if (
        row.get("claim") !== claim ||

        row.get("status") !== "sending"
      ) {
        throw Error(
          "Claim changed"
        );
      }

      tx.update(
        ref,

        {
          status:
            "sent",

          providerId:
            data.id,

          sentAt:
            Date.now()
        }
      );
    }
  );

  return "sent";
}
