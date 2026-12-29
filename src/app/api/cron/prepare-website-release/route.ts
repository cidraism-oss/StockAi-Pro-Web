import {
  websiteDomain
} from "@/lib/websiteDomain";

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
   AUTOMATED WEBSITE PRODUCTION,
   HOSTING AND DOMAIN PREPARATION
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
       SOURCE CONVERSION STATISTICS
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
       PROCESS INDIVIDUAL CUSTOMER WEBSITES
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

        if (
          result === "prepared" ||

          result === "existing"
        ) {
          /* ================================
             STEP 3
             GENERATE PRODUCTION PLAN
             ================================ */

          const state =
            await planWebsiteConversion(
              db,
              row.id
            );

          conversion[state]++;

          if (state !== "blocked") {
            /* ==============================
               STEP 4
               EXECUTE PRODUCTION CONVERSION
               ============================== */

            const result =
              await stageWebsiteConversion(
                db,
                row.id
              );

            staging[result]++;

            if (
              result === "existing" ||

              result === "staged"
            ) {
              /* ============================
                 STEP 5
                 PREPARE WEBSITE HOSTING
                 ============================ */

              const next =
                await prepareWebsiteDeployment(
                  db,
                  row.id
                );

              deployment[next]++;

              /* ============================
                 STEP 6
                 PREPARE CUSTOMER DOMAIN

                 Automatically allocate
                 StockAI-Pro subdomains.

                 Retrieve customer-owned
                 hostname submissions and
                 prepare DNS verification.
                 ============================ */

              if (
                next === "prepared" ||

                next === "existing"
              ) {
                await websiteDomain(
                  db,

                  row.get("job"),

                  row.get("owner"),

                  undefined,

                  row.id
                );
              }
            }
          }
        }
      } catch {
        /* ==================================
           ISOLATE INDIVIDUAL WEBSITE FAILURES
           ================================== */

        counts.errors++;

        console.error(
          "Website preparation or conversion planning failed",
          row.id
        );
      }
    }

    /* ======================================
       SAVE CURRENT PROCESSING POSITION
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
       RETURN PRODUCTION PROCESSING RESULTS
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
