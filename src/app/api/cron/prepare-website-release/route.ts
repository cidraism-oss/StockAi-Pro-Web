import {
  FieldPath
} from "firebase-admin/firestore";

import {
  database
} from "@/lib/store";

import {
  prepareWebsiteRelease
} from "@/lib/prepareWebsiteRelease";

/* ==========================================
   STOCKAI CORE
   AUTOMATED WEBSITE RELEASE PREPARATION
   ========================================== */

export const dynamic =
  "force-dynamic";

export const maxDuration = 60;

/* ==========================================
   SCHEDULED PRODUCTION RELEASE SERVICE
   ========================================== */

export async function GET(
  req: Request
) {
  const secret =
    process.env.CRON_SECRET;

  /* VERIFY SCHEDULED SERVICE AUTHORITY */

  if (
    !secret ||

    req.headers.get(
      "authorization"
    ) !== "Bearer " + secret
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
       RETRIEVE PREVIOUS PROCESSING POSITION
       ====================================== */

    const cursor = db.doc(
      "coreServiceState/websiteReleases"
    );

    const after = (
      await cursor.get()
    ).get("after");

    /* ======================================
       IDENTIFY CUSTOMER-APPROVED WEBSITES
       ====================================== */

    let query = db

      .collection(
        "coreWebsiteReviews"
      )

      .where(
        "state",
        "==",
        "approved"
      )

      .where(
        "mode",
        "==",
        "live"
      )

      .orderBy(
        FieldPath.documentId()
      );

    /* CONTINUE FROM PREVIOUS POSITION */

    if (after) {
      query = query.startAfter(
        after
      );
    }

    /* PROCESS CONTROLLED RELEASE BATCHES */

    const page = await query

      .limit(5)

      .get();

    /* ======================================
       RELEASE PROCESSING STATISTICS
       ====================================== */

    const counts = {
      prepared: 0,

      existing: 0,

      blocked: 0,

      skipped: 0,

      errors: 0
    };

    /* ======================================
       PREPARE INDIVIDUAL WEBSITE RELEASES
       ====================================== */

    for (const row of page.docs) {
      try {
        const result =
          await prepareWebsiteRelease(
            db,

            row.id
          );

        counts[result]++;

      } catch {
        counts.errors++;

        console.error(
          "Website release preparation failed",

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

    /* RETURN RELEASE PROCESSING RESULTS */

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
          "Release queue unavailable"
      },

      {
        status: 503
      }
    );
  }
}
