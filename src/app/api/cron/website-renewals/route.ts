import {
  FieldPath
} from "firebase-admin/firestore";

import {
  database
} from "@/lib/store";

import {
  syncRenewal
} from "@/lib/websiteRenewals";

export const dynamic =
  "force-dynamic";

export const runtime =
  "nodejs";

export const maxDuration = 60;

/* ==========================================
   STOCKAI-PRO WEBSITE RENEWAL PROCESSOR
   ========================================== */

const reply = (
  body: object,

  status = 200
) =>
  Response.json(
    body,

    {
      status,

      headers: {
        "Cache-Control":
          "no-store"
      }
    }
  );

/* ==========================================
   AUTOMATIC RENEWAL PROCESSING
   ========================================== */

export async function GET(
  req: Request
) {
  const key =
    process.env.CRON_SECRET;

  /* Authenticate the scheduled request. */

  if (
    !key ||

    req.headers.get("authorization") !==
      "Bearer " + key
  ) {
    return reply(
      {},
      401
    );
  }

  try {
    const db = database();

    const cfg = await db.doc(
      "settings/coreEngines"
    ).get();

    /* ======================================
       GLOBAL RENEWAL SWITCH
       ====================================== */

    if (
      cfg.get("websiteRenewals") !== true
    ) {
      return reply({
        state:
          "off"
      });
    }

    const plans = db.collection(
      "coreWebsiteRenewals"
    );

    const now = Date.now();

    /* ======================================
       FIND SUBSCRIPTIONS REQUIRING ATTENTION
       ====================================== */

    const due = await plans
      .where(
        "next",
        "<=",
        now
      )
      .orderBy(
        "next"
      )
      .limit(15)
      .get();

    /* ======================================
       RESUME WEBSITE DISCOVERY
       ====================================== */

    const cursor = db.doc(
      "coreRenewalJobs/discovery"
    );

    const saved =
      await cursor.get();

    const from =
      saved.get("from");

    let q = db
      .collection(
        "coreWebsiteLive"
      )
      .where(
        "firstLiveAt",
        ">",
        0
      )
      .orderBy(
        "firstLiveAt"
      )
      .orderBy(
        FieldPath.documentId()
      );

    if (from) {
      q = q.startAfter(
        from.time,
        from.id
      );
    }

    const page =
      await q.limit(10).get();

    /* ======================================
       COMBINE EXISTING AND NEW SUBSCRIPTIONS
       ====================================== */

    const ids = new Set(
      due.docs.map(
        d => d.id
      )
    );

    if (page.size) {
      const existing = await db.getAll(
        ...page.docs.map(
          d => plans.doc(d.id)
        )
      );

      for (const d of existing) {
        if (!d.exists) {
          ids.add(d.id);
        }
      }
    }

    /* ======================================
       CONTROLLED PARALLEL PROCESSING
       ====================================== */

    let failed = 0;

    const list = [...ids];

    for (
      let i = 0;

      i < list.length;

      i += 4
    ) {
      await Promise.all(
        list
          .slice(i, i + 4)
          .map(
            async id => {
              try {
                await syncRenewal(
                  db,
                  id
                );
              } catch {
                failed++;

                /* ==========================
                   ISOLATE FAILED RECORDS
                   ========================== */

                await db.runTransaction(
                  async tx => {
                    const ref =
                      plans.doc(id);

                    const r =
                      await tx.get(ref);

                    if (
                      r.exists &&

                      r.get("next") <= now
                    ) {
                      tx.update(
                        ref,

                        {
                          next:
                            now + 3600000
                        }
                      );
                    }

                    tx.set(
                      db.doc(
                        "coreRenewalIssues/" +
                        id
                      ),

                      {
                        at:
                          now,

                        reason:
                          "check-source"
                      }
                    );
                  }
                );
              }
            }
          )
      );
    }

    /* ======================================
       SAVE WEBSITE DISCOVERY POSITION
       ====================================== */

    const last =
      page.docs[page.size - 1];

    await cursor.set({
      from:
        page.size === 10

          ? {
              time:
                last.get(
                  "firstLiveAt"
                ),

              id:
                last.id
            }

          : null,

      at:
        now
    });

    return reply(
      {
        checked:
          list.length,

        failed
      },

      failed
        ? 503
        : 200
    );
  } catch {
    return reply(
      {
        state:
          "unavailable"
      },

      503
    );
  }
}
