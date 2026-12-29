import {
  stageWebsiteConversion
} from "@/lib/stageWebsiteConversion";

import {
  activateWebsitePurchase
} from "@/lib/activateWebsitePurchase";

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
   STOCKAI-PRO
   AUTOMATED WEBSITE PURCHASE ACTIVATION,
   RELEASE PREPARATION, CONVERSION PLANNING
   AND PRODUCTION CANDIDATE REGISTRATION
   ========================================== */

export const dynamic = "force-dynamic";

export const maxDuration = 60;

/* ==========================================
   SCHEDULED PRODUCTION PREPARATION SERVICE
   ========================================== */

export async function GET(req: Request) {
  const secret =
    process.env.CRON_SECRET;

  /* ========================================
     VERIFY SCHEDULED SERVICE AUTHORITY
     ======================================== */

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
       RETRIEVE EXISTING PROCESSING POSITION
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

    /* CONTINUE PREVIOUS PROCESSING QUEUE */

    if (after) {
      query = query.startAfter(after);
    }

    /* RETRIEVE CONTROLLED PROCESSING BATCH */

    const page = await query
      .limit(5)
      .get();

    /* ======================================
       WEBSITE PURCHASE ACTIVATION STATISTICS
       ====================================== */

    const purchases = {
      activated: 0,

      existing: 0,

      waiting: 0,

      blocked: 0
    };

    /* ======================================
       PRODUCTION CANDIDATE STATISTICS
       ====================================== */

    const staging = {
      staged: 0,

      existing: 0,

      waiting: 0,

      requirements: 0,

      blocked: 0
    };

    /* ======================================
       EXISTING RELEASE PREPARATION STATISTICS
       ====================================== */

    const counts = {
      prepared: 0,

      existing: 0,

      blocked: 0,

      skipped: 0,

      errors: 0
    };

    /* ======================================
       PRODUCTION CONVERSION STATISTICS
       ====================================== */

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
        /* ==================================
           STEP 1
           VERIFY PAYMENT AND ACTIVATE PURCHASE

           Existing purchased websites retain
           their original production workflow.
           ================================== */

        const purchase =
          await activateWebsitePurchase(
            db,
            row.id
          );

        purchases[purchase]++;

        /* ==================================
           PREVENT UNPAID OR INVALID WEBSITE
           PROJECTS FROM ENTERING PRODUCTION
           ================================== */

        if (
          purchase === "blocked" ||

          purchase === "waiting"
        ) {
          counts.blocked++;

          continue;
        }

        /* ==================================
           STEP 2
           PREPARE APPROVED WEBSITE SNAPSHOT

           Preserve the approved customer
           website and its revision history.
           ================================== */

        const result =
          await prepareWebsiteRelease(
            db,
            row.id
          );

        counts[result]++;

        /* ==================================
           STEP 3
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

          /* ================================
             STEP 4
             PREPARE PRODUCTION CONVERSION

             Confirm completed quality testing,
             original source integrity and
             database registration.
             ================================ */

          if (state !== "blocked") {
            const result =
              await stageWebsiteConversion(
                db,
                row.id
              );

            staging[result]++;
          }
        }
      } catch {
        /* ==================================
           ISOLATE INDIVIDUAL BUILD FAILURES

           A failed website must not prevent
           the remaining batch from processing.
           ================================== */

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

        purchases,

        conversion,

        staging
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
