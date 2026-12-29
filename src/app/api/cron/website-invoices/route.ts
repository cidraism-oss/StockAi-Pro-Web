import {
  FieldPath
} from "firebase-admin/firestore";

import {
  database
} from "@/lib/store";

import {
  InvoiceHold,
  issueWebsiteInvoice
} from "@/lib/websiteInvoice";

/* ==========================================
   STOCKAI-PRO
   AUTOMATED WEBSITE INVOICE PROCESSING
   ========================================== */

export const dynamic = "force-dynamic";

export const runtime = "nodejs";

export const maxDuration = 60;

/* ==========================================
   PROCESS PENDING CUSTOMER INVOICES
   ========================================== */

export async function GET(req: Request) {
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
    return new Response(
      null,

      {
        status: 401
      }
    );
  }

  try {
    const db = database();

    /* ======================================
       LOAD PROCESSING CURSOR
       ====================================== */

    const cursor = db.doc(
      "coreServiceState/websiteInvoiceCursor"
    );

    const after = (
      await cursor.get()
    ).get("after");

    /* ======================================
       IDENTIFY PENDING CUSTOMER INVOICES
       ====================================== */

    let query = db
      .collection(
        "coreWebsiteHandovers"
      )
      .where(
        "invoice.state",
        "==",
        "pending"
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

    /* ======================================
       PROCESSING STATISTICS
       ====================================== */

    const counts = {
      issued: 0,

      existing: 0,

      held: 0,

      errors: 0
    };

    /* ======================================
       GENERATE EACH VERIFIED INVOICE
       ====================================== */

    for (const row of page.docs) {
      try {
        const state =
          await issueWebsiteInvoice(
            db,
            row.id
          );

        counts[state]++;
      } catch (error) {
        /* ==================================
           ISOLATE INDIVIDUAL INVOICE FAILURES
           ================================== */

        if (error instanceof InvoiceHold) {
          counts.held++;
        } else {
          counts.errors++;
        }

        console.warn(
          "Website invoice needs review",

          row.id
        );
      }
    }

    /* ======================================
       SAVE NEXT PROCESSING POSITION
       ====================================== */

    await cursor.set({
      after:
        page.size === 5
          ? page.docs[4].id
          : "",

      updated:
        Date.now()
    });

    /* ======================================
       RETURN INVOICE PROCESSING RESULTS
       ====================================== */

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
          "Invoice queue unavailable."
      },

      {
        status: 503
      }
    );
  }
}
