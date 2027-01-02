import {
  FieldPath
} from "firebase-admin/firestore";

import {
  database
} from "@/lib/store";

import {
  assemblePaid
} from "@/lib/assemblePaidRevision";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   AUTOMATED PAID REVISION ASSEMBLY
   ========================================== */

export const dynamic =
  "force-dynamic";

export const maxDuration =
  60;

/* ==========================================
   PROCESS NEXT GENERATED REVISION DRAFT
   ========================================== */

export async function GET(
  req: Request
) {
  /* ========================================
     VERIFY SCHEDULED SERVICE AUTHORITY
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
      "serviceCursors/paidAssembly"
    );

    const last = (
      await cursor.get()
    ).get("last");

    /* ======================================
       IDENTIFY GENERATED REVISION DRAFTS
       ====================================== */

    let query = db
      .collection(
        "revisionPlanningQueue"
      )
      .where(
        "state",

        "==",

        "drafted"
      )
      .orderBy(
        FieldPath.documentId()
      );

    if (last) {
      query =
        query.startAfter(last);
    }

    const row = (
      await query
        .limit(1)
        .get()
    ).docs[0];

    /* ======================================
       SAVE CURRENT PROCESSING POSITION
       ====================================== */

    await cursor.set({
      last:
        row?.id ?? null,

      at:
        Date.now()
    });

    /* ======================================
       EXECUTE REVISION PACKAGE ASSEMBLY
       ====================================== */

    return Response.json({
      state:
        row

          ? await assemblePaid(
              db,

              row.id
            )

          : "idle"
    });
  } catch {
    return Response.json(
      {
        error:
          "Assembly pending verification."
      },

      {
        status: 503
      }
    );
  }
}
