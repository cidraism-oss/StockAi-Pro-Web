import {
  FieldPath
} from "firebase-admin/firestore";

import {
  database
} from "@/lib/store";

import {
  planPaidRevision
} from "@/lib/planPaidRevision";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   AUTOMATED PAID REVISION PLANNING
   ========================================== */

export const dynamic =
  "force-dynamic";

export const maxDuration =
  60;

/* ==========================================
   PROCESS PAID REVISION DEVELOPMENT QUEUE
   ========================================== */

export async function GET(
  req: Request
) {
  /* ========================================
     AUTHORISE SCHEDULED SERVICE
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
      "serviceCursors/paidRevisionPlans"
    );

    const last = (
      await cursor.get()
    ).get("last");

    /* ======================================
       LOAD UNPROCESSED REVISION REQUESTS
       ====================================== */

    let query = db
      .collection(
        "revisionPlanningQueue"
      )
      .where(
        "state",

        "==",

        "pending_validation"
      )
      .orderBy(
        FieldPath.documentId()
      );

    if (last) {
      query =
        query.startAfter(last);
    }

    /* ======================================
       LIMIT PROCESSING WORKLOAD
       ====================================== */

    const page = await query
      .limit(5)
      .get();

    const stop =
      Date.now() + 35000;

    const counts: Record<string, number> = {
      scoped:
        0,

      review:
        0,

      blocked:
        0,

      skipped:
        0,

      held:
        0
    };

    let scanned = 0;

    /* ======================================
       PROCESS INDIVIDUAL DEVELOPMENT JOBS
       ====================================== */

    for (const row of page.docs) {
      if (Date.now() > stop) {
        break;
      }

      scanned++;

      try {
        const result =
          await planPaidRevision(
            db,

            row.id
          );

        counts[result]++;
      } catch {
        counts.held++;
      }
    }

    /* ======================================
       DETERMINE NEXT PROCESSING POSITION
       ====================================== */

    const next =
      scanned === page.size &&
      page.size < 5

        ? null

        : page.docs[scanned - 1]?.id ??
          null;

    /* ======================================
       RECORD PROCESSING RESULTS
       ====================================== */

    await cursor.set({
      last:
        next,

      scanned,

      ...counts,

      at:
        Date.now()
    });

    return Response.json({
      scanned,

      ...counts
    });
  } catch {
    return Response.json(
      {
        error:
          "Planning unavailable."
      },

      {
        status: 503
      }
    );
  }
}
