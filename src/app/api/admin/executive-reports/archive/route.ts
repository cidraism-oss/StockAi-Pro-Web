import {
  FieldPath,
  type Query
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  period,
  kinds,
  type Report
} from "@/lib/executiveReports";

export const dynamic =
  "force-dynamic";

export const runtime =
  "nodejs";

/* ==========================================
   STOCKAI-PRO EXECUTIVE REPORT ARCHIVE
   ========================================== */

const reply = (
  data: object,
  status = 200
) =>
  Response.json(
    data,

    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );

/* ==========================================
   VALIDATE REPORT IDENTIFIERS
   ========================================== */

const valid = (
  id: string
) =>
  /^(daily|weekly|monthly|annual)-\d{4}-\d{2}-\d{2}$/
    .test(id);

/* ==========================================
   OWNER-ONLY ARCHIVE AND ACTIVITY API
   ========================================== */

export async function GET(
  req: Request
) {
  try {
    const user =
      await identity(req);

    if (
      user?.role !== "admin" ||

      user.uid !==
        process.env.STOCKAI_OWNER_UID
    ) {
      return reply(
        {},
        403
      );
    }

    const db = user.db;

    const archive = db.collection(
      "coreExecutiveReports"
    );

    const params =
      new URL(req.url).searchParams;

    const id =
      params.get("id");

    const before =
      params.get("before");

    /* ======================================
       SELECTED REPORT OPERATIONAL ACTIVITY
       ====================================== */

    if (id !== null) {
      if (
        !valid(id) ||
        before !== null
      ) {
        return reply(
          {},
          400
        );
      }

      const r = (
        await archive.doc(id).get()
      ).get("report") as
        Report | undefined;

      if (
        !r ||
        !kinds.includes(r.kind)
      ) {
        return reply(
          {},
          404
        );
      }

      /* Derive dates from the stored report. */

      const p = period(
        r.kind,
        r.end
      );

      if (
        p.id !== id ||
        p.start !== r.start ||
        p.end > Date.now()
      ) {
        return reply(
          {},
          409
        );
      }

      /* ====================================
         PERIOD-SPECIFIC ACTIVITY COUNTS
         ==================================== */

      async function count(
        name: string,
        orders = false
      ) {
        try {
          let q = db
            .collection(name)
            .where(
              "mode",
              "==",
              "live"
            );

          if (orders) {
            q = q.where(
              "productType",
              "==",
              "website"
            );
          }

          /*
             Existing purchase documents use
             Firestore timestamps.

             Review decisions and deployment
             requests use millisecond values.
          */

          return (
            await q
              .where(
                "createdAt",

                ">=",

                orders
                  ? new Date(p.start)
                  : p.start
              )
              .where(
                "createdAt",

                "<",

                orders
                  ? new Date(p.end)
                  : p.end
              )
              .count()
              .get()
          ).data().count;
        } catch {
          return null;
        }
      }

      /* ====================================
         COLLECT OPERATIONAL ACTIVITY
         ==================================== */

      const [
        reviews,
        orders,
        deployments
      ] = await Promise.all([
        count(
          "coreWebsiteReviews"
        ),

        count(
          "appBuilderPurchases",
          true
        ),

        count(
          "coreWebsiteDeployments"
        )
      ]);

      return reply({
        reviews,

        orders,

        deployments,

        at:
          Date.now()
      });
    }

    /* ======================================
       HISTORICAL REPORT PAGINATION
       ====================================== */

    let q: Query = archive
      .orderBy(
        "report.end",
        "desc"
      )
      .orderBy(
        FieldPath.documentId(),
        "desc"
      );

    if (before !== null) {
      if (!valid(before)) {
        return reply(
          {},
          400
        );
      }

      const cursor =
        await archive.doc(before).get();

      if (
        !cursor.exists ||

        !Number.isSafeInteger(
          cursor.get("report.end")
        )
      ) {
        return reply(
          {},
          409
        );
      }

      q = q.startAfter(cursor);
    }

    /*
       Retrieve one additional document to
       determine whether more reports exist.
    */

    const snap =
      await q.limit(31).get();

    return reply({
      more:
        snap.size > 30,

      reports:
        snap.docs
          .slice(0, 30)
          .map(
            d => ({
              report:
                d.get("report"),

              state:
                d.get("state")
            })
          )
    });
  } catch {
    return reply(
      {},
      503
    );
  }
}
