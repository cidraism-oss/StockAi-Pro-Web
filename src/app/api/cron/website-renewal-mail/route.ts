import {
  database
} from "@/lib/store";

import {
  processNotice
} from "@/lib/renewalMail";

export const dynamic =
  "force-dynamic";

export const runtime =
  "nodejs";

export const maxDuration = 60;

/* ==========================================
   STOCKAI-PRO AUTOMATED RENEWAL EMAILS
   ========================================== */

const reply = (
  body: object,

  status = 200
) =>
  Response.json(
    body,

    {
      status,

      headers: {
        "Cache-Control":
          "no-store"
      }
    }
  );

/* ==========================================
   AUTHENTICATED SCHEDULED PROCESSOR
   ========================================== */

export async function GET(
  req: Request
) {
  const secret =
    process.env.CRON_SECRET;

  if (
    !secret ||

    req.headers.get("authorization") !==
      "Bearer " + secret
  ) {
    return reply(
      {},
      401
    );
  }

  try {
    const db = database();

    const cfg = await db.doc(
      "settings/coreEngines"
    ).get();

    /* ======================================
       VERIFY RENEWAL EMAIL SWITCHES
       ====================================== */

    if (
      cfg.get("websiteRenewals") !== true ||

      cfg.get("websiteRenewalMail") !== true
    ) {
      return reply({
        state:
          "off"
      });
    }

    const q = db.collection(
      "coreWebsiteRenewalNotices"
    );

    /* ======================================
       RETRIEVE NEW AND INTERRUPTED EMAILS
       ====================================== */

    const [
      fresh,
      retries
    ] = await Promise.all([
      q
        .where(
          "status",
          "==",
          "queued"
        )
        .orderBy(
          "createdAt"
        )
        .limit(4)
        .get(),

      q
        .where(
          "status",
          "==",
          "sending"
        )
        .where(
          "retryAt",
          "<=",
          Date.now()
        )
        .orderBy(
          "retryAt"
        )
        .limit(2)
        .get()
    ]);

    /* Remove duplicate notification IDs. */

    const ids = [
      ...new Set(
        [
          ...fresh.docs,

          ...retries.docs
        ].map(
          d => d.id
        )
      )
    ];

    let sent = 0;

    let failed = 0;

    /* ======================================
       CONTROLLED PARALLEL EMAIL DELIVERY
       ====================================== */

    for (
      let i = 0;

      i < ids.length;

      i += 2
    ) {
      await Promise.all(
        ids
          .slice(i, i + 2)
          .map(
            async id => {
              try {
                const result =
                  await processNotice(
                    db,
                    id
                  );

                if (result === "sent") {
                  sent++;
                }
              } catch {
                failed++;
              }
            }
          )
      );
    }

    /* ======================================
       RETURN PROCESSING SUMMARY
       ====================================== */

    return reply(
      {
        checked:
          ids.length,

        sent,

        failed
      },

      failed
        ? 503
        : 200
    );
  } catch {
    return reply(
      {
        state:
          "unavailable"
      },

      503
    );
  }
}
