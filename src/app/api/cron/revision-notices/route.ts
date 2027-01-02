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

import * as api
  from "@/lib/productionAccess";

import {
  revisionNotice
} from "@/lib/revisionNotice";

export const dynamic =
  "force-dynamic";

export const maxDuration =
  60;

export async function GET(
  req: Request
) {
  const {
    CRON_SECRET,

    REVISION_MAIL_ENABLED,

    RESEND_API_KEY,

    RESEND_FROM
  } = process.env;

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
    return new Response(
      null,

      {
        status: 503
      }
    );
  }

  const db =
    database();

  const auth =
    getAuth(
      getApp("stockai-web")
    );

  const mail =
    new Resend(
      RESEND_API_KEY
    );

  const cursor =
    db.doc(
      "coreServiceState/paidRevisionNotices"
    );

  const last = (
    await cursor.get()
  ).get("last");

  let query = db
    .collection(
      "paidRevisionPreviewPackages"
    )
    .where(
      "state",

      "==",

      "pending_preview"
    )
    .orderBy(
      FieldPath.documentId()
    );

  if (last) {
    query =
      query.startAfter(last);
  }

  const page =
    await query
      .limit(10)
      .get();

  let sent = 0;

  let failed = 0;

  for (
    const item of page.docs
  ) {
    try {
      const ok =
        await revisionNotice(
          db,

          api,

          item.id,

          async (
            uid,

            id,

            reminder
          ) => {
            const user =
              await auth.getUser(uid);

            if (
              user.disabled ||

              !user.emailVerified ||

              !user.email
            ) {
              throw Error(
                "Account unavailable"
              );
            }

            const result =
              await mail.emails.send(
                {
                  from:
                    RESEND_FROM,

                  to:
                    user.email,

                  subject:
                    reminder

                      ? "Reminder to review your website"

                      : "Your website revision is ready",

                  text:
                    "Sign in to review your proposed changes. Your live website remains unchanged.\n\n" +

                    "https://www.stockai-pro.co.za/customer-portal/revisions?key=" +

                    item.id
                },

                {
                  idempotencyKey:
                    id
                }
              );

            if (
              result.error ||

              !result.data?.id
            ) {
              throw Error(
                "Mail unavailable"
              );
            }

            return result.data.id;
          }
        );

      if (ok) {
        sent++;
      }

    } catch {
      failed++;
    }
  }

  await cursor.set({
    last:
      page.size === 10

        ? page.docs[9].id

        : null
  });

  return Response.json({
    scanned:
      page.size,

    sent,

    failed
  });
}
