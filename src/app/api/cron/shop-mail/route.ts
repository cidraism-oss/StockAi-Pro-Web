import {
  database
} from "@/lib/store";

import {
  getAuth
} from "firebase-admin/auth";

import {
  getApp
} from "firebase-admin/app";

import {
  FieldValue
} from "firebase-admin/firestore";

import {
  message
} from "@/lib/fulfilment";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const {
    CRON_SECRET,
    RESEND_API_KEY,
    RESEND_FROM,
    STOCKAI_PAYMENT_ORIGIN: origin
  } = process.env;

  if (
    !CRON_SECRET ||

    req.headers.get("authorization") !==
      "Bearer " + CRON_SECRET
  ) {
    return Response.json(
      {
        ok: false
      },
      {
        status: 403
      }
    );
  }

  const db = database();

  const queue = await db
    .collection("shopMail")
    .where(
      "due",
      "<=",
      Date.now()
    )
    .limit(10)
    .get();

  if (
    !queue.empty &&
    (
      !RESEND_API_KEY ||

      !RESEND_FROM ||

      !origin?.startsWith("https://")
    )
  ) {
    return Response.json(
      {
        ok: false
      },
      {
        status: 503
      }
    );
  }

  await Promise.all(
    queue.docs.map(
      async (row) => {
        const ref = row.ref;

        const task = await db.runTransaction(
          async (tx) => {
            const job = (
              await tx.get(ref)
            ).data();

            if (
              !job ||
              !(job.due <= Date.now())
            ) {
              return;
            }

            const info = db.doc(job.path);

            const order =
              info.parent.parent!;

            const [
              detail,
              header
            ] = await tx.getAll(
              info,
              order
            );

            const data = detail.data();

            if (
              !data ||

              data.paymentStatus !== "paid" ||

              data.paymentReference !==
                job.reference ||

              data.status === "cancelled"
            ) {
              tx.delete(ref);

              return;
            }

            if (
              job.attempts >= 10 ||

              Date.now() - job.first >
                23 * 3600000
            ) {
              tx.update(
                info,
                {
                  mailFailures:
                    FieldValue.arrayUnion(
                      job.role
                    )
                }
              );

              tx.delete(ref);

              return;
            }

            tx.update(
              ref,
              {
                first:
                  job.first ?? Date.now(),

                attempts:
                  job.attempts + 1,

                due:
                  Date.now() +
                  Math.min(
                    3600000,

                    120000 *
                      2 ** job.attempts
                  )
              }
            );

            return {
              job,

              data,

              id:
                order.id,

              total:
                header.get("totalMinor"),

              currency:
                header.get("currency")
            };
          }
        );

        if (!task) {
          return;
        }

        try {
          const {
            job,
            data,
            id,
            total,
            currency
          } = task;

          let to = data.email;

          if (job.role === "owner") {
            const owner = await getAuth(
              getApp("stockai-web")
            ).getUser(job.owner);

            if (
              !owner.emailVerified ||

              !owner.email ||

              owner.disabled
            ) {
              return;
            }

            to = owner.email;
          }

          if (job.role === "courier") {
            to = data.fulfilment.courier;
          }

          const text = message(
            job.role,

            id,

            data,

            total,

            currency,

            new URL(
              "/courier#" + job.token,
              origin
            ).href
          );

          const response = await fetch(
            "https://api.resend.com/emails",

            {
              method:
                "POST",

              redirect:
                "error",

              signal:
                AbortSignal.timeout(8000),

              headers: {
                Authorization:
                  "Bearer " + RESEND_API_KEY,

                "Content-Type":
                  "application/json",

                "Idempotency-Key":
                  "shop/" + row.id
              },

              body: JSON.stringify({
                from:
                  RESEND_FROM,

                to:
                  [to],

                subject:
                  (
                    job.role === "courier"
                      ? "Delivery request "
                      : "Paid order "
                  ) + id,

                text
              })
            }
          );

          if (
            response.ok &&
            (await response.json()).id
          ) {
            await ref.delete();
          }
        } catch {
          /* Scheduled retry retains the
             same email key. */
        }
      }
    )
  );

  return Response.json({
    ok: true,

    processed:
      queue.size
  });
}
