import {
  FieldPath
} from "firebase-admin/firestore";

import {
  database
} from "@/lib/store";

import {
  prepareWebsiteRelease
} from "@/lib/prepareWebsiteRelease";

import {
  planWebsiteConversion
} from "@/lib/planWebsiteConversion";

/* ==========================================
   STOCKAI CORE
   AUTOMATED WEBSITE RELEASE PREPARATION
   AND PRODUCTION CONVERSION PLANNING
   ========================================== */

export const dynamic =
  "force-dynamic";

export const maxDuration = 60;

/* ==========================================
   SCHEDULED PRODUCTION PREPARATION SERVICE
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
       RETRIEVE PROCESSING POSITION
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

    /* CONTINUE PROCESSING PREVIOUS QUEUE */

    if (after) {
      query = query.startAfter(
        after
      );
    }

    /* RETRIEVE CONTROLLED PROCESSING BATCH */

    const page = await query

      .limit(5)

      .get();

    /* ======================================
       RELEASE PREPARATION STATISTICS
       ====================================== */

    const counts = {
      prepared: 0,

      existing: 0,

      blocked: 0,

      skipped: 0,

      errors: 0
    };

    /* PRODUCTION CONVERSION STATISTICS */

    const conversion = {
      planned: 0,

      unchanged: 0,

      blocked: 0
    };

    /* ======================================
       PROCESS INDIVIDUAL WEBSITE RELEASES
       ====================================== */

    for (const row of page.docs) {
      try {
        /* PREPARE APPROVED WEBSITE SNAPSHOT */

        const result =
          await prepareWebsiteRelease(
            db,

            row.id
          );

        counts[result]++;

        /* ==================================
           GENERATE PRODUCTION CONVERSION PLAN
           ================================== */

        if (
          result === "prepared" ||

          result === "existing"
        ) {
          const state =
            await planWebsiteConversion(
              db,

              row.id
            );

          conversion[state]++;
        }

      } catch {
        counts.errors++;

        console.error(
          "Website preparation or conversion planning failed",

          row.id
        );
      }
    }

    /* ======================================
       SAVE PROCESSING POSITION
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
       RETURN PRODUCTION PREPARATION RESULTS
       ====================================== */

    return Response.json(
      {
        ...counts,

        conversion
      },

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
