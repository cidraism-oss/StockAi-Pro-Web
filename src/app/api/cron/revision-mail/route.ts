import {
  getApp
} from "firebase-admin/app";

import {
  getAuth
} from "firebase-admin/auth";

import {
  FieldPath
} from "firebase-admin/firestore";

import {
  Resend
} from "resend";

import {
  database
} from "@/lib/store";

import {
  access
} from "@/lib/previewAccess.mjs";

/* ==========================================
   STOCKAI CORE
   WEBSITE REVISION EMAIL NOTIFICATIONS
   ========================================== */

export const dynamic =
  "force-dynamic";

export const maxDuration = 60;

/* ==========================================
   AUTOMATED NOTIFICATION SERVICE
   ========================================== */

export async function GET(
  req: Request
) {
  const {
    CRON_SECRET,
    RESEND_API_KEY,
    RESEND_FROM,
    REVISION_MAIL_ENABLED
  } = process.env;

  /* VERIFY SCHEDULED SERVICE AUTHORITY */

  if (
    !CRON_SECRET ||

    req.headers.get(
      "authorization"
    ) !== "Bearer " + CRON_SECRET
  ) {
    return new Response(
      null,
      {
        status: 401
      }
    );
  }

  /* DISABLE LIVE EMAILS UNTIL CONFIGURED */

  if (
    REVISION_MAIL_ENABLED !== "true"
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

    const auth = getAuth(
      getApp("stockai-web")
    );

    const mail = new Resend(
      RESEND_API_KEY
    );

    /* ======================================
       RETRIEVE NOTIFICATION QUEUE POSITION
       ====================================== */

    const cursor = db.doc(
      "coreServiceState/revisionMail"
    );

    const last = (
      await cursor.get()
    ).data();

    const cutoff =
      Date.now() - 23 * 3600000;

    let query = db
      .collection(
        "coreWebsiteDeliveries"
      )

      .where(
        "deliveredAt",
        ">=",
        cutoff
      )

      .orderBy("deliveredAt")

      .orderBy(
        FieldPath.documentId()
      );

    if (
      last &&

      last.at >= cutoff &&

      last.id
    ) {
      query = query.startAfter(
        last.at,
        last.id
      );
    }

    const page = await query
      .limit(10)
      .get();

    let accepted = 0;

    let errors = 0;

    /* ======================================
       PROCESS COMPLETED WEBSITE REVISIONS
       ====================================== */

    for (const row of page.docs) {
      const d = row.data();

      /* EXCLUDE TEST AND INVALID RELEASES */

      if (
        d.mode !== "live" ||

        !/^[a-f0-9]{64}$/.test(
          row.id
        ) ||

        !Number.isSafeInteger(
          d.deliveredAt
        ) ||

        d.deliveredAt > Date.now()
      ) {
        continue;
      }

      const ref = db.doc(
        "coreRevisionMail/" + row.id
      );

      try {
        /* ==================================
           RESERVE NOTIFICATION
           ================================== */

        const claim =
          await db.runTransaction(
            async tx => {
              const [
                record,
                delivery
              ] = await tx.getAll(
                ref,
                row.ref
              );

              const now = Date.now();

              const attempts =
                record.get("attempts") ?? 0;

              /* PREVENT DUPLICATE EMAILS */

              if (
                record.get("state") ===
                  "accepted" ||

                record.get("until") > now ||

                attempts >= 3 ||

                d.deliveredAt <
                  now - 23 * 3600000 ||

                !delivery.updateTime?.isEqual(
                  row.updateTime
                )
              ) {
                return false;
              }

              /* VERIFY CUSTOMER ACCESS */

              const p = await access(
                db,
                tx,
                d.job,
                d.owner
              );

              if (
                !p ||

                p.mode !== "live" ||

                p.project !== d.project ||

                p.receipt !== d.receipt ||

                p.row.get("revisionId") !==
                  row.id ||

                !(
                  p.ready ||
                  p.status === "expired"
                )
              ) {
                return false;
              }

              /* REGISTER EMAIL ATTEMPT */

              tx.set(
                ref,
                {
                  state: "sending",

                  attempts:
                    attempts + 1,

                  until:
                    now + 300000,

                  updated: now
                }
              );

              return true;
            }
          );

        if (!claim) {
          continue;
        }

        /* ==================================
           RETRIEVE VERIFIED CUSTOMER EMAIL
           ================================== */

        const user =
          await auth.getUser(d.owner);

        if (
          user.disabled ||

          !user.emailVerified ||

          !user.email
        ) {
          throw Error(
            "Verified email unavailable"
          );
        }

        /* ==================================
           CREATE SECURE CUSTOMER PORTAL LINK
           ================================== */

        const link =
          "https://www.stockai-pro.co.za/customer-portal?revision=" +
          row.id;

        /* ==================================
           SEND CUSTOMER NOTIFICATION
           ================================== */

        const result =
          await mail.emails.send(
            {
              from: RESEND_FROM,

              to: user.email,

              subject:
                "Your revised website is ready for review",

              text:
                "Your updated website is available. Sign in to review it and check your remaining included revisions.\n\n" +
                link
            },

            {
              idempotencyKey:
                "website-revision-" +
                row.id
            }
          );

        if (
          result.error ||
          !result.data?.id
        ) {
          throw Error(
            "Email submission failed"
          );
        }

        /* RECORD SUCCESSFUL PROVIDER ACCEPTANCE */

        await ref.update({
          state: "accepted",

          messageId:
            result.data.id,

          updated:
            Date.now()
        });

        accepted++;

      } catch {
        errors++;
      }
    }

    /* ======================================
       SAVE PROCESSING POSITION
       ====================================== */

    const end = page.docs[9];

    await cursor.set(
      end
        ? {
            at: end.get("deliveredAt"),

            id: end.id
          }
        : {
            at: 0,

            id: ""
          }
    );

    return Response.json(
      {
        accepted,
        errors
      },

      {
        status:
          errors ? 503 : 200
      }
    );

  } catch {
    return Response.json(
      {
        error:
          "Revision mail unavailable"
      },

      {
        status: 503
      }
    );
  }
}
