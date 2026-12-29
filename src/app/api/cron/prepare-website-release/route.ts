import {
  prepareWebsiteDeployment
} from "@/lib/prepareWebsiteDeployment";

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
   AUTOMATED WEBSITE PRODUCTION AND
   DEPLOYMENT PREPARATION SERVICE
   ========================================== */

export const dynamic =
  "force-dynamic";

export const maxDuration = 60;

/* ==========================================
   SCHEDULED WEBSITE PRODUCTION SERVICE
   ========================================== */

export async function GET(req: Request) {
  const secret =
    process.env.CRON_SECRET;

  /* ========================================
     VERIFY SCHEDULED SERVICE AUTHORITY
     ======================================== */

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

    /* CONTINUE PREVIOUS PROCESSING QUEUE */

    if (after) {
      query = query.startAfter(after);
    }

    /* CONTROLLED PROCESSING BATCH */

    const page = await query
      .limit(5)
      .get();

    /* ======================================
       PURCHASE ACTIVATION STATISTICS
       ====================================== */

    const purchases = {
      activated: 0,

      existing: 0,

      waiting: 0,

      blocked: 0
    };

    /* ======================================
       PRODUCTION SOURCE CONVERSION STATISTICS
       ====================================== */

    const staging = {
      staged: 0,

      existing: 0,

      waiting: 0,

      requirements: 0,

      blocked: 0
    };

    /* ======================================
       HOSTING PREPARATION STATISTICS
       ====================================== */

    const deployment = {
      prepared: 0,

      existing: 0,

      waiting: 0,

      blocked: 0
    };

    /* ======================================
       WEBSITE RELEASE STATISTICS
       ====================================== */

    const counts = {
      prepared: 0,

      existing: 0,

      blocked: 0,

      skipped: 0,

      errors: 0
    };

    /* ======================================
       PRODUCTION PLANNING STATISTICS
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
           ================================== */

        const purchase =
          await activateWebsitePurchase(
            db,
            row.id
          );

        purchases[purchase]++;

        /* PREVENT UNPAID PRODUCTION BUILDS */

        if (
          purchase === "blocked" ||

          purchase === "waiting"
        ) {
          counts.blocked++;

          continue;
        }

        /* ==================================
           STEP 2
           PRESERVE APPROVED WEBSITE SOURCE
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
             EXECUTE PRODUCTION CONVERSION
             ================================ */

          if (state !== "blocked") {
            const result =
              await stageWebsiteConversion(
                db,
                row.id
              );

            staging[result]++;

            /* ==============================
               STEP 5
               PREPARE VERIFIED WEBSITE HOSTING

               Deployment preparation proceeds
               after the converted production
               quality worker records a pass.
               ============================== */

            if (
              result === "existing" ||

              result === "staged"
            ) {
              const next =
                await prepareWebsiteDeployment(
                  db,
                  row.id
                );

              deployment[next]++;
            }
          }
        }
      } catch {
        /* ==================================
           ISOLATE INDIVIDUAL WEBSITE FAILURES

           Continue processing the remaining
           customer websites in this batch.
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
       RETURN WEBSITE PROCESSING RESULTS
       ====================================== */

    return Response.json(
      {
        ...counts,

        purchases,

        conversion,

        staging,

        deployment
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
