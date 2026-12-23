import {
  identity
} from "@/lib/identity";

import {
  access,
  hash
} from "@/lib/previewAccess.mjs";

/* ==========================================
   STOCKAI CORE
   CUSTOMER REVISION DELIVERY UPDATES
   ========================================== */

export const dynamic =
  "force-dynamic";

/* ==========================================
   RETRIEVE CUSTOMER WEBSITE REVISIONS
   ========================================== */

export async function GET(
  req: Request
) {
  try {
    const user =
      await identity(req);

    /* CUSTOMER ACCESS ONLY */

    if (
      user?.role !== "customer"
    ) {
      return new Response(
        null,
        {
          status: 403
        }
      );
    }

    const {
      db,
      uid
    } = user;

    /* IDENTIFY DIRECT EMAIL NOTIFICATION */

    const id =
      new URL(req.url)
        .searchParams
        .get("revision");

    if (
      id !== null &&

      !/^[a-f0-9]{64}$/.test(id)
    ) {
      return new Response(
        null,
        {
          status: 400
        }
      );
    }

    /* ======================================
       RETRIEVE COMPLETED DELIVERY RECORDS
       ====================================== */

    const ledger = db.collection(
      "coreWebsiteDeliveries"
    );

    const docs = id
      ? [
          await ledger.doc(id).get()
        ]
      : (
          await ledger

            .where(
              "owner",
              "==",
              uid
            )

            .orderBy(
              "deliveredAt",
              "desc"
            )

            .limit(12)

            .get()
        ).docs;

    /* ======================================
       VERIFY INDIVIDUAL WEBSITE DELIVERIES
       ====================================== */

    const rows = await Promise.all(
      docs.map(
        async doc => {
          const d = doc.data();

          if (
            !d ||
            d.owner !== uid
          ) {
            return null;
          }

          return db.runTransaction(
            async tx => {
              const p = await access(
                db,
                tx,
                d.job,
                uid
              );

              /* VERIFY CURRENT WEBSITE VERSION */

              if (
                !p ||

                p.receipt !== d.receipt ||

                p.mode !== d.mode ||

                p.project !== d.project ||

                p.row.get("revisionId") !==
                  doc.id
              ) {
                return null;
              }

              /* IDENTIFY CURRENT REVIEW */

              const reviewId = hash(
                JSON.stringify([
                  p.mode,

                  uid,

                  p.project,

                  d.job,

                  p.receipt
                ])
              );

              /* RETRIEVE PURCHASE AND REVIEW */

              const [
                purchase,
                review
              ] = await tx.getAll(
                db.doc(
                  "appBuilderPurchases/" +
                  p.project
                ),

                db.doc(
                  "coreWebsiteReviews/" +
                  reviewId
                )
              );

              /* ==================================
                 CALCULATE REVISION ALLOWANCE
                 ================================== */

              const used =
                purchase.get(
                  "revisionsUsed"
                );

              const limit =
                purchase.get(
                  "revisionLimit"
                ) ?? 4;

              if (
                !Number.isSafeInteger(
                  used
                ) ||

                !Number.isSafeInteger(
                  limit
                ) ||

                used !== d.round ||

                used < 1 ||

                limit < used ||

                limit > 4
              ) {
                return null;
              }

              /* RETURN CUSTOMER-FACING RECORD */

              return {
                id:
                  doc.id,

                job:
                  d.job,

                title:
                  String(
                    purchase.get("title") ||
                    "Website"
                  ).slice(0, 120),

                test:
                  p.mode === "test",

                round:
                  used,

                remaining:
                  limit - used,

                at:
                  d.deliveredAt,

                state:
                  review.get("state") ??
                  "pending",

                ready:
                  p.ready,

                expired:
                  p.status === "expired"
              };
            }
          );
        }
      )
    );

    /* ======================================
       RETURN AUTHORISED REVISION UPDATES
       ====================================== */

    return Response.json(
      {
        rows:
          rows.filter(Boolean)
      },

      {
        headers: {
          "Cache-Control":
            "private, no-store"
        }
      }
    );

  } catch {
    return new Response(
      null,
      {
        status: 503
      }
    );
  }
}
