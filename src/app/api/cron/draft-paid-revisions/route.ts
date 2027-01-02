import {
  FieldPath
} from "firebase-admin/firestore";

import {
  database
} from "@/lib/store";

import {
  draftPaid
} from "@/lib/paidDraft";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   AUTOMATED PAID REVISION DRAFTING
   ========================================== */

export const dynamic =
  "force-dynamic";

export const maxDuration =
  60;

/* ==========================================
   PROCESS NEXT APPROVED REVISION SCOPE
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
        error:
          "Denied"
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
      "serviceCursors/paidDrafts"
    );

    const last = (
      await cursor.get()
    ).get("last");

    /* ======================================
       IDENTIFY NEXT SCOPED REQUEST
       ====================================== */

    let q = db
      .collection(
        "revisionPlanningQueue"
      )
      .where(
        "state",

        "==",

        "scoped"
      )
      .orderBy(
        FieldPath.documentId()
      );

    if (last) {
      q = q.startAfter(last);
    }

    const row = (
      await q
        .limit(1)
        .get()
    ).docs[0];

    /* ======================================
       RESTART QUEUE SCAN WHEN COMPLETE
       ====================================== */

    if (!row) {
      await cursor.set({
        last:
          null
      });

      return Response.json({
        state:
          "idle"
      });
    }

    /* ======================================
       SAVE CURRENT PROCESSING POSITION
       ====================================== */

    await cursor.set({
      last:
        row.id,

      at:
        Date.now()
    });

    /* ======================================
       EXECUTE REVISION DRAFT GENERATION
       ====================================== */

    return Response.json({
      state:
        await draftPaid(
          db,

          row.id
        )
    });
  } catch {
    return Response.json(
      {
        error:
          "Draft held for review."
      },

      {
        status: 503
      }
    );
  }
}
