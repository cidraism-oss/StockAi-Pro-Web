import {
  randomUUID
} from "node:crypto";

import {
  getApp
} from "firebase-admin/app";

import {
  getAuth
} from "firebase-admin/auth";

import type {
  DocumentReference
} from "firebase-admin/firestore";

import {
  database
} from "@/lib/store";

import {
  hash
} from "@/lib/previewAccess.mjs";

import {
  checkAccount,
  AccessDenied
} from "@/lib/productionAccess";

/* ==========================================
   STOCKAI-PRO
   WEBSITE ENQUIRY EMAIL PROCESSING
   ========================================== */

export const dynamic = "force-dynamic";

export const runtime = "nodejs";

export const maxDuration = 60;

const subject =
  "New website enquiries | StockAI-Pro";

const uuid =
  /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;

/* ==========================================
   PROCESS INDIVIDUAL NOTIFICATION
   ========================================== */

async function processMail(
  ref: DocumentReference,
  from: string,
  key: string
) {
  const db = ref.firestore;

  const token = randomUUID();

  /* ========================================
     CLAIM NOTIFICATION
     ======================================== */

  const claim = await db.runTransaction(
    async tx => {
      const row = await tx.get(ref);

      const q = row.data();

      const now = Date.now();

      if (
        !q ||
        !Number.isSafeInteger(q.due) ||
        q.due > now
      ) {
        return;
      }

      function stop(state: string) {
        tx.update(ref, {
          state,
          due: null,
          token: null,
          updated: now
        });

        return undefined;
      }

      /* VALIDATE QUEUE RECORD */

      if (
        !/^brief-[a-f0-9]{64}$/.test(q.job) ||
        !/^[a-f0-9]{64}$/.test(q.reference) ||
        !Number.isSafeInteger(q.created) ||
        q.created > now ||
        ref.id !== hash(
          JSON.stringify([
            q.job,
            Math.floor(q.created / 600000)
          ])
        ) ||
        !Number.isSafeInteger(q.attempts) ||
        !Number.isSafeInteger(q.checks)
      ) {
        return stop("invalid");
      }

      const poll = !!q.providerId;

      if (
        poll &&
        !uuid.test(q.providerId)
      ) {
        return stop("invalid");
      }

      /* LIMIT RETRIES AND STATUS CHECKS */

      if (
        poll
          ? q.checks >= 8
          : q.attempts >= 4 ||
            now - q.created >= 36000000
      ) {
        return stop("unconfirmed");
      }

      /* VERIFY STORED ENQUIRY */

      const [
        entry,
        settings,
        engines
      ] = await tx.getAll(
        db.doc(
          "coreBuildJobs/" +
          q.job +
          "/liveEnquiries/" +
          q.reference
        ),
        db.doc("settings/platform"),
        db.doc("settings/coreEngines")
      );

      /* PLATFORM MAINTENANCE CONTROL */

      if (
        !settings.exists ||
        settings.get("maintenance") === true ||
        engines.get("core") !== true ||
        engines.get("website") !== true
      ) {
        tx.update(ref, {
          due: now + 600000,
          token: null
        });

        return;
      }

      const d = entry.data();

      if (
        !d ||
        d.job !== q.job ||
        d.preview !== false ||
        d.mode !== "live" ||
        d.created !== q.created ||
        d.consentAt !== q.created ||
        typeof d.owner !== "string" ||
        d.owner ===
          process.env.CORE_TEST_CUSTOMER_UID ||
        d.project !==
          "project-" +
          hash(
            JSON.stringify([
              d.owner,
              q.job,
              "live"
            ])
          )
      ) {
        return stop("blocked");
      }

      /* VERIFY WEBSITE PURCHASE */

      const purchase = await tx.get(
        db.doc(
          "appBuilderPurchases/" + d.project
        )
      );

      if (
        purchase.get("ownerUid") !== d.owner ||
        purchase.get("quoteId") !== q.job ||
        purchase.get("reviewId") !== d.release ||
        purchase.get("mode") !== "live" ||
        purchase.get("productType") !== "website" ||
        purchase.get("status") !== "paid"
      ) {
        return stop("blocked");
      }

      /* VERIFY CUSTOMER ACCOUNT */

      try {
        await checkAccount(
          db,
          tx,
          d.owner
        );
      } catch (error) {
        if (error instanceof AccessDenied) {
          return stop("blocked");
        }

        throw error;
      }

      /* RESERVE PROCESSING WINDOW */

      tx.update(ref, {
        token,
        due: now + 120000,
        updated: now,
        attempts:
          q.attempts + Number(!poll),
        checks:
          q.checks + Number(poll)
      });

      return {
        q,
        owner: d.owner as string,
        poll
      };
    }
  );

  if (!claim) {
    return "skipped";
  }

  const {
    q,
    owner,
    poll
  } = claim;

  /* ========================================
     SAVE PROCESSING RESULT
     ======================================== */

  async function save(
    state: string,
    delay = 0,
    extra: Record<string, string> = {}
  ) {
    return db.runTransaction(async tx => {
      const row = await tx.get(ref);

      if (
        row.get("token") !== token
      ) {
        return "skipped";
      }

      tx.update(ref, {
        ...extra,
        state,
        token: null,
        updated: Date.now(),
        due: delay
          ? Date.now() + delay
          : null
      });

      return state;
    });
  }

  /* ========================================
     VERIFY RECIPIENT AND SEND EMAIL
     ======================================== */

  try {
    const account = await getAuth(
      getApp("stockai-web")
    ).getUser(owner);

    const to = account.email;

    if (
      account.disabled ||
      !account.emailVerified ||
      !to ||
      !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(to)
    ) {
      return save("blocked");
    }

    /* GENERATE PRIVATE NOTIFICATION */

    const body = JSON.stringify({
      from,
      to: [to],
      subject,
      text:
        "You have new website enquiries. Sign in and select My websites, then View live enquiries.\n\n" +
        "https://www.stockai-pro.co.za/customer-portal"
    });

    const fingerprint = hash(body);

    /* PREVENT RECIPIENT OR MESSAGE CHANGES
       DURING AN EXISTING DELIVERY ATTEMPT */

    if (
      q.fingerprint &&
      q.fingerprint !== fingerprint
    ) {
      return save("changed");
    }

    if (!poll && !q.fingerprint) {
      const pinned = await db.runTransaction(
        async tx => {
          const row = await tx.get(ref);

          if (
            row.get("token") !== token
          ) {
            return false;
          }

          tx.update(ref, {
            fingerprint
          });

          return true;
        }
      );

      if (!pinned) {
        return "skipped";
      }
    }

    /* ======================================
       RESEND EMAIL REQUEST
       ====================================== */

    const res = await fetch(
      "https://api.resend.com/emails" +
        (
          poll
            ? "/" + q.providerId
            : ""
        ),
      {
        method: poll ? "GET" : "POST",

        redirect: "error",

        cache: "no-store",

        signal: AbortSignal.timeout(7000),

        headers: {
          Authorization: "Bearer " + key,

          ...(
            poll
              ? {}
              : {
                  "Content-Type":
                    "application/json",

                  "Idempotency-Key":
                    "enquiry-" + ref.id
                }
          )
        },

        body: poll
          ? undefined
          : body
      }
    );

    /* HANDLE PROVIDER REJECTIONS */

    if (!res.ok) {
      if (
        !poll &&
        [400, 401, 403, 422].includes(
          res.status
        )
      ) {
        return save("rejected");
      }

      throw Error();
    }

    const data = await res.json();

    if (
      typeof data.id !== "string" ||
      !uuid.test(data.id)
    ) {
      throw Error();
    }

    /* PROVIDER ACCEPTED EMAIL */

    if (!poll) {
      return save(
        "accepted",
        120000,
        {
          providerId: data.id
        }
      );
    }

    /* ======================================
       VALIDATE EMAIL DELIVERY RESPONSE
       ====================================== */

    if (
      data.id !== q.providerId ||
      data.subject !== subject ||
      !Array.isArray(data.to) ||
      data.to.length !== 1 ||
      data.to[0] !== to
    ) {
      throw Error();
    }

    const event = data.last_event;

    /* PERMANENT DELIVERY FAILURE */

    if (
      [
        "failed",
        "bounced",
        "complained",
        "suppressed",
        "canceled"
      ].includes(event)
    ) {
      return save(
        "failed",
        0,
        { event }
      );
    }

    /* CONFIRMED DELIVERY */

    if (
      [
        "delivered",
        "opened",
        "clicked"
      ].includes(event)
    ) {
      return save(
        "delivered",
        0,
        { event }
      );
    }

    /* WAIT FOR FINAL DELIVERY STATUS */

    return save(
      "pending",
      300000 * (q.checks + 1)
    );
  } catch {
    /* TEMPORARY ERROR RETRY */

    return save(
      poll ? "pending" : "retry",
      120000 *
        2 ** (
          poll
            ? q.checks
            : q.attempts
        )
    );
  }
}

/* ==========================================
   AUTOMATED SCHEDULED PROCESS
   ========================================== */

export async function GET(req: Request) {
  const {
    CRON_SECRET,
    WEBSITE_ENQUIRY_MAIL_ENABLED,
    RESEND_FROM,
    RESEND_API_KEY
  } = process.env;

  /* AUTHORISE AUTOMATION */

  if (
    !CRON_SECRET ||
    req.headers.get("authorization") !==
      "Bearer " + CRON_SECRET
  ) {
    return new Response(
      null,
      { status: 401 }
    );
  }

  /* PREVENT PREMATURE LIVE EMAILS */

  if (
    WEBSITE_ENQUIRY_MAIL_ENABLED !== "true"
  ) {
    return Response.json({
      enabled: false
    });
  }

  const from = RESEND_FROM?.trim();
  const key = RESEND_API_KEY?.trim();

  if (
    !from ||
    !key ||
    /[\r\n]/.test(from)
  ) {
    return new Response(
      null,
      { status: 503 }
    );
  }

  try {
    const start = Date.now();

    /* LOAD DUE NOTIFICATIONS */

    const rows = await database()
      .collection("coreWebsiteEnquiryMail")
      .where("due", ">=", 0)
      .where("due", "<=", start)
      .orderBy("due")
      .limit(12)
      .get();

    const results: string[] = [];

    /* PROCESS WITH EXECUTION TIME LIMIT */

    for (const row of rows.docs) {
      if (
        Date.now() - start > 40000
      ) {
        break;
      }

      results.push(
        await processMail(
          row.ref,
          from,
          key
        ).catch(() => "error")
      );
    }

    return Response.json(
      { results },
      {
        status: results.includes("error")
          ? 503
          : 200,

        headers: {
          "Cache-Control": "no-store"
        }
      }
    );
  } catch {
    return new Response(
      null,
      { status: 503 }
    );
  }
}
