import {
  queueWebsiteRouting
} from "@/lib/queueWebsiteRouting";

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
   AUTOMATED WEBSITE RELEASE PROCESSING
   ========================================== */

export const dynamic = "force-dynamic";

export const maxDuration = 60;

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
       LOAD CURRENT PROCESSING POSITION
       ====================================== */

    const cursor = db.doc(
      "coreServiceState/websiteReleases"
    );

    const after = (
      await cursor.get()
    ).get("after");

    /* ======================================
       FIND APPROVED PRODUCTION WEBSITES
       ====================================== */

    let query = db
      .collection("coreWebsiteReviews")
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

    const page = await query
      .limit(5)
      .get();

    /* ======================================
       PROCESSING STATISTICS
       ====================================== */

    const routing = {
      queued: 0,
      existing: 0,
      waiting: 0,
      blocked: 0
    };

    const purchases = {
      activated: 0,
      existing: 0,
      waiting: 0,
      blocked: 0
    };

    const staging = {
      staged: 0,
      existing: 0,
      waiting: 0,
      requirements: 0,
      blocked: 0
    };

    const deployment = {
      prepared: 0,
      existing: 0,
      waiting: 0,
      blocked: 0
    };

    const counts = {
      prepared: 0,
      existing: 0,
      blocked: 0,
      skipped: 0,
      errors: 0
    };

    const conversion = {
      planned: 0,
      unchanged: 0,
      blocked: 0
    };

    /* ======================================
       PROCESS APPROVED CUSTOMER WEBSITES
       ====================================== */

    for (const row of page.docs) {
      try {
        /* ==================================
           ACTIVATE VERIFIED PURCHASE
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
           PREPARE PRODUCTION RELEASE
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
             PLAN WEBSITE CONVERSION
             ================================ */

          const state =
            await planWebsiteConversion(
              db,
              row.id
            );

          conversion[state]++;

          if (state !== "blocked") {
            /* ==============================
               STAGE PRODUCTION SOURCE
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
                 PREPARE WEBSITE DEPLOYMENT
                 ============================ */

              const next =
                await prepareWebsiteDeployment(
                  db,
                  row.id
                );

              deployment[next]++;

              if (
                next === "prepared" ||
                next === "existing"
              ) {
                /* ==========================
                   VERIFY WEBSITE DOMAIN
                   ========================== */

                const domain =
                  await websiteDomain(
                    db,

                    row.get("job"),

                    row.get("owner"),

                    undefined,

                    row.id
                  );

                /* ==========================
                   PREPARE PERMANENT ROUTING
                   ========================== */

                if (
                  domain.state ===
                    "pending_dns" &&

                  domain.kind ===
                    "existing" &&

                  domain.host &&

                  domain.txt
                ) {
                  const reg = db.doc(
                    "coreDomainRegistrations/" +
                    row.get("job")
                  );

                  await db.runTransaction(
                    async (tx) => {
                      const r = (
                        await tx.get(reg)
                      ).data();

                      if (
                        r?.managed &&

                        r.owner ===
                          row.get("owner") &&

                        r.status ===
                          "registered" &&

                        r.registration.host ===
                          domain.host &&

                        !r.dnsStatus &&

                        !r.dnsDue
                      ) {
                        tx.update(
                          reg,
                          {
                            dnsStatus:
                              "queued",

                            dnsDue:
                              Date.now()
                          }
                        );
                      }
                    }
                  );
                }

                if (
                  domain.state === "verified"
                ) {
                  const routeState =
                    await queueWebsiteRouting(
                      db,

                      row.id,

                      row.get("job"),

                      row.get("owner")
                    );

                  routing[routeState]++;
                } else {
                  routing.waiting++;
                }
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

        deployment,

        routing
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
