import {
  reconcile
} from "@/lib/merchantReconciliation";

import {
  database
} from "@/lib/store";

import {
  FieldValue
} from "firebase-admin/firestore";

/* ==========================================
   STOCKAI-PRO
   MERCHANT PAYMENT AUTOMATION
   ========================================== */

export const dynamic = "force-dynamic";

export const maxDuration = 45;

/* ==========================================
   MERCHANT ONBOARDING INVITATIONS
   ========================================== */

async function invitations() {
  const db = database();

  /* VERIFY ADMIN ACTIVATION SWITCH */

  if (
    (
      await db.doc(
        "settings/shopOnboarding"
      ).get()
    ).get("enabled") !== true
  ) {
    return;
  }

  /* RETRIEVE OUTSTANDING INVITATIONS */

  const queue = await db
    .collection("shopInvitations")
    .where(
      "due",
      "<=",
      Date.now()
    )
    .limit(5)
    .get();

  if (queue.empty) {
    return;
  }

  /* ========================================
     VERIFY EMAIL CONFIGURATION
     ======================================== */

  const {
    RESEND_FROM,
    RESEND_API_KEY,
    STOCKAI_PAYMENT_ORIGIN: origin
  } = process.env;

  if (
    !RESEND_FROM ||

    !RESEND_API_KEY ||

    !origin?.startsWith("https://")
  ) {
    throw Error();
  }

  const url = new URL(
    "/customer-portal#merchant-payments",
    origin
  ).href;

  /* ========================================
     PROCESS MERCHANT INVITATIONS
     ======================================== */

  await Promise.all(
    queue.docs.map(
      async (row) => {
        const email = await db.runTransaction(
          async (tx) => {
            const data = (
              await tx.get(row.ref)
            ).data();

            if (
              !data ||
              !(data.due <= Date.now())
            ) {
              return;
            }

            /* VERIFY WEBSITE PURCHASE PAYMENT */

            const payment = await tx.get(
              db.doc(
                "coreWebsitePayments/" +
                data.job
              )
            );

            if (
              payment.get("mode") !==
                "live" ||

              payment.get("state") !==
                "verified" ||

              payment.get("uid") !==
                data.owner ||

              payment.get("reference") !==
                data.reference ||

              Date.now() - data.first >
                23 * 3600000
            ) {
              tx.update(
                row.ref,

                {
                  due:
                    FieldValue.delete(),

                  review:
                    true
                }
              );

              return;
            }

            /* RESERVE INVITATION PROCESSING */

            tx.update(
              row.ref,

              {
                first:
                  data.first ?? Date.now(),

                due:
                  Date.now() + 900000
              }
            );

            return payment.get("email");
          }
        );

        if (!email) {
          return;
        }

        /* ====================================
           SEND CUSTOMER PAYSTACK INVITATION
           ==================================== */

        const res = await fetch(
          "https://api.resend.com/emails",

          {
            method:
              "POST",

            headers: {
              Authorization:
                "Bearer " +
                RESEND_API_KEY,

              "Content-Type":
                "application/json",

              "Idempotency-Key":
                "shop-onboarding/" +
                row.id
            },

            redirect:
              "error",

            signal:
              AbortSignal.timeout(8000),

            body: JSON.stringify({
              from:
                RESEND_FROM,

              to:
                [email],

              subject:
                "Set up payments for your shop",

              text:
                "Your website purchase is confirmed. Once your shop is active, sign in to connect your own Paystack business account. Order requests remain available without online payment. Never send a password or secret key by email.\n" +
                url
            })
          }
        );

        /* VERIFY EMAIL PROVIDER ACCEPTANCE */

        if (
          !res.ok ||
          !(await res.json()).id
        ) {
          throw Error();
        }

        /* MARK INVITATION AS SENT */

        await row.ref.update({
          due:
            FieldValue.delete(),

          sentAt:
            Date.now()
        });
      }
    )
  );
}

/* ==========================================
   AUTHENTICATED SCHEDULED PROCESSING
   ========================================== */

export async function GET(
  req: Request
) {
  if (
    !process.env.CRON_SECRET ||

    req.headers.get("authorization") !==
      "Bearer " + process.env.CRON_SECRET
  ) {
    return Response.json(
      {
        ok:
          false
      },

      {
        status:
          403
      }
    );
  }

  try {
    const [
      processed
    ] = await Promise.all([
      reconcile(),

      invitations()
    ]);

    return Response.json({
      ok:
        true,

      processed
    });
  } catch {
    return Response.json(
      {
        ok:
          false
      },

      {
        status:
          503
      }
    );
  }
}
