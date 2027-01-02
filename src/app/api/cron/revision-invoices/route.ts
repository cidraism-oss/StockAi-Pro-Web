import {
  FieldPath
} from "firebase-admin/firestore";

import {
  database
} from "@/lib/store";

import {
  issueRevisionInvoice
} from "@/lib/issueRevisionInvoice";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   AUTOMATED REVISION INVOICE PROCESSOR
   ========================================== */

export const dynamic =
  "force-dynamic";

export const maxDuration =
  60;

/* ==========================================
   PROCESS OUTSTANDING PAID REVISIONS
   ========================================== */

export async function GET(
  req: Request
) {
  /* ========================================
     VERIFY SCHEDULED SERVICE ACCESS
     ======================================== */

  const secret =
    process.env.CRON_SECRET;

  if (
    !secret ||

    req.headers.get("authorization") !==
      "Bearer " + secret
  ) {
    return Response.json(
      {
        error: "Denied"
      },

      {
        status: 403
      }
    );
  }

  try {
    const db =
      database();

    /* ======================================
       RESTORE PROCESSING POSITION
       ====================================== */

    const cursor = db.doc(
      "serviceCursors/revisionInvoices"
    );

    const last = (
      await cursor.get()
    ).get("last");

    /* ======================================
       FIND PAID REVISION REQUESTS
       ====================================== */

    let q = db
      .collection(
        "liveRevisionRequests"
      )
      .where(
        "state",

        "==",

        "paid"
      )
      .orderBy(
        FieldPath.documentId()
      );

    if (last) {
      q = q.startAfter(last);
    }

    /* ======================================
       LIMIT PROCESSING WORKLOAD
       ====================================== */

    const page = await q
      .limit(20)
      .get();

    const stop =
      Date.now() + 35000;

    let scanned = 0;

    let issued = 0;

    let held = 0;

    /* ======================================
       GENERATE CUSTOMER INVOICES
       ====================================== */

    for (const row of page.docs) {
      if (Date.now() > stop) {
        break;
      }

      scanned++;

      /* SKIP ALREADY INVOICED REQUESTS */

      if (row.get("invoiceNumber")) {
        continue;
      }

      try {
        if (
          await issueRevisionInvoice(
            db,

            row.id
          )
        ) {
          issued++;
        }
      } catch {
        held++;
      }
    }

    /* ======================================
       DETERMINE NEXT PROCESSING POSITION
       ====================================== */

    const next =
      scanned === page.size &&
      page.size < 20

        ? null

        : page.docs[scanned - 1]?.id ??
          null;

    /* ======================================
       SAVE PROCESSING PROGRESS
       ====================================== */

    await cursor.set({
      last:
        next,

      scanned,

      issued,

      held,

      at:
        Date.now()
    });

    return Response.json({
      scanned,

      issued,

      held
    });
  } catch {
    return Response.json(
      {
        error:
          "Invoice processing unavailable."
      },

      {
        status: 503
      }
    );
  }
}
