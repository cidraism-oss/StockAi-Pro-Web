import {
  randomUUID
} from "node:crypto";

import {
  getApp
} from "firebase-admin/app";

import {
  getAuth
} from "firebase-admin/auth";

import {
  FieldPath,
  type Firestore
} from "firebase-admin/firestore";

import {
  Resend
} from "resend";

import {
  database
} from "@/lib/store";

import {
  checkAccount
} from "@/lib/productionAccess";

import {
  hash
} from "@/lib/previewAccess.mjs";

/* ==========================================
   STOCKAI-PRO
   AUTOMATED WEBSITE PURCHASE CONFIRMATION
   ========================================== */

export const dynamic = "force-dynamic";

export const runtime = "nodejs";

export const maxDuration = 60;

/* ==========================================
   VALIDATE RECORD IDENTIFIERS
   ========================================== */

const valid = (
  value: unknown
): value is string =>
  typeof value === "string" &&
  /^[a-f0-9]{64}$/.test(value);

/* ==========================================
   ESCAPE CUSTOMER EMAIL CONTENT
   ========================================== */

function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/* ==========================================
   GENERATE CUSTOMER CONFIRMATION EMAIL
   ========================================== */

function message(
  from: string,
  to: string,
  name: string,
  site: string,
  invitation: string,
  number: string,
  pdf: Buffer
) {
  const setup =
    "https://www.stockai-pro.co.za/customer-portal/setup?invite=" +
    invitation;

  const subject =
    "Your website is live | StockAI-Pro";

  /* ========================================
     PLAIN TEXT EMAIL VERSION
     ======================================== */

  const text = [
    "Hello " + name + ",",

    "Thank you for your purchase. Your website is now live.",

    "Visit your website\n" + site,

    "Your paid invoice " +
      number +
      " is attached as a PDF.",

    "Set up your customer portal\n" +
      setup,

    "Use the same verified email address you used for your purchase.",

    "The StockAI-Pro team"
  ].join("\n\n");

  /* ========================================
     STOCKAI-PRO BRANDED HTML EMAIL
     ======================================== */

  const html = `
    <div style="
      background:#070b1a;
      padding:24px;
      font-family:Arial,sans-serif;
      color:#eff6ff;
    ">
      <div style="
        max-width:560px;
        margin:auto;
        background:#111a31;
        border:1px solid #20516a;
        border-radius:18px;
        padding:26px;
        line-height:1.6;
      ">

        <strong style="
          color:#67e8f9;
          font-size:20px;
        ">
          StockAI-Pro
        </strong>

        <h1 style="
          font-size:26px;
          line-height:1.2;
        ">
          Your website is live!
        </h1>

        <p>
          Hello ${escapeHtml(name)},
        </p>

        <p>
          Thank you for your purchase.
          Your website is ready for visitors.
        </p>

        <p>
          <a
            href="${escapeHtml(site)}"
            style="
              color:#67e8f9;
              word-break:break-all;
            "
          >
            ${escapeHtml(site)}
          </a>
        </p>

        <p>
          Your paid invoice
          <strong>${escapeHtml(number)}</strong>
          is attached as a PDF.
        </p>

        <p>
          Use the same verified email address
          you used for your purchase.
        </p>

        <p>
          <a
            href="${setup}"
            style="
              display:inline-block;
              background:#67e8f9;
              color:#071126;
              padding:12px 18px;
              border-radius:9px;
              text-decoration:none;
              font-weight:bold;
            "
          >
            Set up my customer portal
          </a>
        </p>

        <p style="color:#cbd5e1;">
          The StockAI-Pro team
        </p>

      </div>
    </div>
  `;

  /* ========================================
     ATTACH VERIFIED PDF INVOICE
     ======================================== */

  return {
    from,

    to,

    subject,

    text,

    html,

    attachments: [
      {
        filename:
          number + ".pdf",

        content:
          pdf.toString("base64"),

        contentType:
          "application/pdf"
      }
    ]
  };
}

/* ==========================================
   PROCESS INDIVIDUAL CUSTOMER EMAIL
   ========================================== */

async function processOne(
  db: Firestore,
  mail: Resend,
  from: string,
  id: string
) {
  if (!valid(id)) {
    return "held" as const;
  }

  const ref = db.doc(
    "coreWebsiteHandovers/" + id
  );

  const token = randomUUID();

  /* ========================================
     ACQUIRE EXCLUSIVE EMAIL PROCESSING LEASE
     ======================================== */

  const claim = await db.runTransaction(
    async (tx) => {
      const row = await tx.get(ref);

      const o =
        row.get("order");

      const e =
        row.get("email");

      const invite =
        row.get("invitation");

      const now = Date.now();

      /* ====================================
         WAIT FOR ALL REQUIRED DOCUMENTS
         ==================================== */

      if (
        row.get("state") !== "queued" ||

        row.get("invoice.state") !== "ready" ||

        invite?.state !== "ready" ||

        ![
          "pending",
          "retry",
          "sending"
        ].includes(e?.state) ||

        row.get("nextAttemptAt") > now ||

        e.until > now
      ) {
        return null;
      }

      /* ====================================
         HOLD UNSAFE OR INCOMPLETE EMAILS
         ==================================== */

      function hold(reason: string) {
        tx.update(
          ref,

          {
            "email.state":
              "held",

            "email.reason":
              reason,

            "email.token":
              null,

            "email.until":
              0,

            updated:
              now
          }
        );

        return null;
      }

      const first =
        e.firstAttemptAt ?? now;

      const attempts =
        e.attempts ?? 0;

      const key =
        "website-handover-" + id;

      /* ====================================
         DUPLICATE SUBMISSION PROTECTION
         ==================================== */

      if (
        e.idempotencyKey !== key ||

        !Number.isSafeInteger(first) ||

        first > now ||

        now - first >= 23 * 3600000 ||

        !Number.isSafeInteger(attempts) ||

        attempts < 0 ||

        attempts >= 8
      ) {
        return hold("review_attempts");
      }

      /* ====================================
         VALIDATE CUSTOMER PURCHASE IDENTITY
         ==================================== */

      if (
        !o ||

        !o.owner ||

        o.owner ===
          process.env.CORE_TEST_CUSTOMER_UID ||

        !/^brief-[a-f0-9]{64}$/.test(
          o.job
        ) ||

        o.reviewId !== id ||

        o.project !==
          "project-" +
          hash(
            JSON.stringify([
              o.owner,
              o.job,
              "live"
            ])
          ) ||

        id !== hash(
          JSON.stringify([
            "live",
            o.owner,
            o.project,
            o.job,
            o.receipt
          ])
        ) ||

        o.currency !== "ZAR" ||

        !Number.isSafeInteger(o.amount) ||

        o.amount <= 0 ||

        typeof o.email !== "string" ||

        !/^[^\s@,;<>]+@[^\s@,;<>]+$/.test(
          o.email
        ) ||

        !valid(invite.id)
      ) {
        return hold("review_order");
      }

      /* ====================================
         VERIFY CUSTOMER ACCOUNT
         ==================================== */

      await checkAccount(
        db,
        tx,
        o.owner
      );

      /* ====================================
         LOAD PURCHASE AND EMAIL DOCUMENTS
         ==================================== */

      const [
        invoice,
        invitation,
        payment,
        purchase,
        agreement,
        domain,
        live,
        platform,
        flags
      ] = await tx.getAll(
        db.doc(
          "coreWebsiteInvoices/" + id
        ),

        db.doc(
          "coreWebsiteInvitations/" +
          invite.id
        ),

        db.doc(
          "coreWebsitePayments/" + o.job
        ),

        db.doc(
          "appBuilderPurchases/" +
          o.project
        ),

        db.doc(
          "coreAgreements/" + o.job
        ),

        db.doc(
          "coreWebsiteDomains/" + id
        ),

        db.doc(
          "coreWebsiteLive/" + id
        ),

        db.doc(
          "settings/platform"
        ),

        db.doc(
          "settings/coreEngines"
        )
      );

      /* ====================================
         CHECK PLATFORM AVAILABILITY
         ==================================== */

      if (
        !platform.exists ||

        platform.get("maintenance") === true ||

        flags.get("core") !== true ||

        flags.get("website") !== true
      ) {
        return null;
      }

      const p = payment.data();

      const a = agreement.data();

      const inv = invoice.data();

      /* ====================================
         REVALIDATE SUCCESSFUL PAYMENT
         ==================================== */

      if (
        !p ||

        !a ||

        p.state !== "verified" ||

        p.mode !== "live" ||

        p.uid !== o.owner ||

        p.id !== o.job ||

        p.project !== o.project ||

        p.email !== o.email ||

        !p.reference ||

        p.reference !==
          o.paymentReference ||

        p.amount !== o.amount ||

        !p.digest ||

        p.digest !== o.paymentDigest ||

        a.owner !== o.owner ||

        a.paymentStatus !== "verified" ||

        a.paymentReference !==
          p.reference ||

        a.digest !== p.digest ||

        a.approval?.reviewId !== id ||

        a.approval.receipt !== o.receipt ||

        a.terms?.price !== o.amount ||

        purchase.get("ownerUid") !==
          o.owner ||

        purchase.get("reviewId") !== id ||

        purchase.get("status") !==
          "paid" ||

        purchase.get("mode") !==
          "live" ||

        purchase.get("approvedReceipt") !==
          o.receipt ||

        purchase.get("amount") !==
          o.amount ||

        purchase.get("paymentReference") !==
          p.reference
      ) {
        return hold("review_payment");
      }

      /* ====================================
         VERIFY CUSTOMER PDF INVOICE
         ==================================== */

      const name =
        inv?.customer?.[0];

      if (
        !inv ||

        inv.owner !== o.owner ||

        inv.project !== o.project ||

        inv.reviewId !== id ||

        inv.paymentReference !==
          p.reference ||

        inv.total !== o.amount ||

        inv.currency !== "ZAR" ||

        !/^WEB-[0-9]{8,16}$/.test(
          inv.number
        ) ||

        inv.number !==
          row.get("invoice.number") ||

        inv.filename !==
          inv.number + ".pdf" ||

        row.get("invoice.path") !==
          invoice.ref.path ||

        typeof name !== "string" ||

        !name.trim() ||

        name.length > 180 ||

        !Buffer.isBuffer(inv.pdf) ||

        inv.pdf.length >= 800000 ||

        inv.pdf
          .subarray(0, 5)
          .toString() !== "%PDF-"
      ) {
        return hold("review_invoice");
      }

      /* ====================================
         VERIFY CUSTOMER PORTAL INVITATION
         ==================================== */

      if (
        invitation.get("owner") !==
          o.owner ||

        invitation.get("reviewId") !==
          id ||

        invitation.get("project") !==
          o.project ||

        invitation.get("email") !==
          o.email ||

        invitation.get("state") !==
          "active" ||

        !Number.isSafeInteger(
          invitation.get("expiresAt")
        ) ||

        invitation.get("expiresAt") <=
          now + 3600000
      ) {
        return hold("review_invitation");
      }

      /* ====================================
         VERIFY CUSTOMER WEBSITE ADDRESS
         ==================================== */

      const host =
        domain.get("host");

      if (
        domain.get("state") !==
          "verified" ||

        domain.get("owner") !==
          o.owner ||

        domain.get("project") !==
          o.project ||

        domain.get("job") !==
          o.job ||

        !/^[a-z0-9.-]{1,240}$/.test(
          host
        ) ||

        o.url !==
          "https://" + host + "/"
      ) {
        return hold("review_domain");
      }

      /* ====================================
         ENSURE CUSTOMER WEBSITE IS LIVE
         ==================================== */

      if (
        live.get("state") !== "live" ||

        live.get("reviewId") !== id ||

        live.get("url") !== o.url ||

        !(
          live.get("validUntil") > now
        ) ||

        live.get("binding.paymentDigest") !==
          p.digest ||

        live.get("binding.receipt") !==
          o.receipt
      ) {
        return null;
      }

      /* ====================================
         GENERATE VERIFIED EMAIL PAYLOAD
         ==================================== */

      const payload = message(
        from,

        o.email,

        name,

        o.url,

        invite.id,

        inv.number,

        inv.pdf
      );

      const digest = hash(
        JSON.stringify(payload)
      );

      /* PREVENT CHANGED CONTENT DURING RETRY */

      if (
        attempts > 0 &&

        e.payloadDigest !== digest
      ) {
        return hold("message_changed");
      }

      /* ====================================
         RESERVE CURRENT EMAIL SUBMISSION
         ==================================== */

      tx.update(
        ref,

        {
          email: {
            state:
              "sending",

            token,

            until:
              now + 120000,

            firstAttemptAt:
              first,

            attempts:
              attempts + 1,

            idempotencyKey:
              key,

            payloadDigest:
              digest
          },

          updated:
            now
        }
      );

      return {
        payload,

        key,

        owner:
          o.owner,

        first,

        attempt:
          attempts + 1
      };
    }
  );

  if (!claim) {
    return (
      await ref.get()
    ).get("email.state") === "held"

      ? "held" as const

      : "waiting" as const;
  }

  let messageId = "";

  let mismatch = false;

  /* ========================================
     VERIFY FIREBASE AUTHENTICATION EMAIL
     ======================================== */

  try {
    const account = await getAuth(
      getApp("stockai-web")
    ).getUser(claim.owner);

    if (
      account.disabled ||

      !account.emailVerified ||

      account.email
        ?.trim()
        .toLowerCase() !== claim.payload.to
    ) {
      mismatch = true;
    } else if (
      Date.now() - claim.first <
        23 * 3600000
    ) {
      /* ====================================
         SEND EMAIL THROUGH RESEND
         ==================================== */

      const sent = await mail.emails.send(
        claim.payload,

        {
          idempotencyKey:
            claim.key
        }
      );

      if (
        !sent.error &&
        sent.data?.id
      ) {
        messageId = sent.data.id;
      }
    }
  } catch {
    /*
      Retry uncertain provider responses
      using the identical request and key.
    */
  }

  /* ========================================
     RECORD EMAIL PROVIDER RESPONSE
     ======================================== */

  return db.runTransaction(
    async (tx) => {
      const row = await tx.get(ref);

      if (
        row.get("email.token") !== token ||

        row.get("email.state") !== "sending"
      ) {
        return "waiting" as const;
      }

      const now = Date.now();

      const clear = {
        "email.token":
          null,

        "email.until":
          0,

        updated:
          now
      };

      /* ====================================
         RECORD SUCCESSFUL EMAIL ACCEPTANCE
         ==================================== */

      if (messageId) {
        tx.update(
          ref,

          {
            ...clear,

            state:
              "accepted",

            "email.state":
              "accepted",

            "email.messageId":
              messageId,

            "email.acceptedAt":
              now
          }
        );

        return "accepted" as const;
      }

      /* ====================================
         CALCULATE NEXT EMAIL RETRY
         ==================================== */

      const next =
        now +
        Math.min(
          3600000,

          60000 *
            2 ** (claim.attempt - 1)
        );

      const held =
        mismatch ||

        claim.attempt >= 8 ||

        next >= claim.first + 23 * 3600000;

      tx.update(
        ref,

        {
          ...clear,

          "email.state":
            held
              ? "held"
              : "retry",

          "email.reason":
            mismatch
              ? "account_changed"
              : "submission_unconfirmed",

          nextAttemptAt:
            next
        }
      );

      return held
        ? "held" as const
        : "retry" as const;
    }
  );
}

/* ==========================================
   AUTOMATED PURCHASE EMAIL SCHEDULE
   ========================================== */

export async function GET(req: Request) {
  const {
    CRON_SECRET,

    RESEND_API_KEY,

    RESEND_FROM,

    WEBSITE_PURCHASE_MAIL_ENABLED
  } = process.env;

  /* ========================================
     AUTHORISE SCHEDULED PROCESS
     ======================================== */

  if (
    !CRON_SECRET ||

    req.headers.get("authorization") !==
      "Bearer " + CRON_SECRET
  ) {
    return new Response(
      null,

      {
        status: 401
      }
    );
  }

  /* ========================================
     PREVENT PREMATURE CUSTOMER EMAILS
     ======================================== */

  if (
    WEBSITE_PURCHASE_MAIL_ENABLED !== "true"
  ) {
    return Response.json({
      disabled: true
    });
  }

  if (
    !RESEND_API_KEY ||
    !RESEND_FROM
  ) {
    return Response.json(
      {
        configured: false
      },

      {
        status: 503
      }
    );
  }

  try {
    const db = database();

    const mail =
      new Resend(RESEND_API_KEY);

    /* ======================================
       LOAD EMAIL QUEUE POSITION
       ====================================== */

    const cursor = db.doc(
      "coreServiceState/websitePurchaseMail"
    );

    const after = (
      await cursor.get()
    ).get("after");

    /* ======================================
       IDENTIFY PENDING CUSTOMER EMAILS
       ====================================== */

    let query = db
      .collection(
        "coreWebsiteHandovers"
      )
      .where(
        "email.state",

        "in",

        [
          "pending",
          "retry",
          "sending"
        ]
      )
      .orderBy(
        FieldPath.documentId()
      );

    if (after) {
      query = query.startAfter(after);
    }

    const page = await query
      .limit(5)
      .get();

    const counts = {
      accepted: 0,

      waiting: 0,

      retry: 0,

      held: 0,

      errors: 0
    };

    /* ======================================
       PROCESS CUSTOMER PURCHASE EMAILS
       ====================================== */

    for (const row of page.docs) {
      try {
        const state = await processOne(
          db,

          mail,

          RESEND_FROM,

          row.id
        );

        counts[state]++;
      } catch {
        counts.errors++;

        console.warn(
          "Website purchase mail needs review",

          row.id
        );
      }
    }

    /* ======================================
       SAVE EMAIL PROCESSING POSITION
       ====================================== */

    await cursor.set({
      after:
        page.size === 5
          ? page.docs[4].id
          : "",

      updated:
        Date.now()
    });

    return Response.json(
      counts,

      {
        status:
          counts.errors
            ? 503
            : 200
      }
    );
  } catch {
    return Response.json(
      {
        error:
          "Purchase mail queue unavailable."
      },

      {
        status: 503
      }
    );
  }
}
