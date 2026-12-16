import {
  identity
} from "../../../../../lib/identity";

import {
  review
} from "../../../../../lib/taxReview";

export const runtime = "nodejs";

function send(
  data: unknown,
  status = 200
) {
  return Response.json(data, {
    status,

    headers: {
      "Cache-Control": "private, no-store"
    }
  });
}

export async function GET(req: Request) {
  try {
    const user = await identity(req);

    if (
      user?.role !== "admin" ||
      user.uid !== process.env.STOCKAI_OWNER_UID
    ) {
      return send(
        {
          error: "Owner access required"
        },
        403
      );
    }

    const q = new URL(
      req.url
    ).searchParams;

    const from = q.get("from") ?? "";

    const to = q.get("to") ?? "";

    const mode = q.get("mode");

    const valid =
      /^20\d\d-(0[1-9]|1[012])$/;

    if (
      !valid.test(from) ||
      !valid.test(to) ||
      from > to ||
      ![
        "vat",
        "pay"
      ].includes(mode ?? "")
    ) {
      return send(
        {
          error: "Check period"
        },
        400
      );
    }

    const months: string[] = [];

    const d = new Date(
      from + "-01T00:00:00Z"
    );

    while (
      d.toISOString().slice(0, 7) <= to
    ) {
      months.push(
        d.toISOString().slice(0, 7)
      );

      if (months.length > 12) {
        return send(
          {
            error: "Select up to 12 months"
          },
          400
        );
      }

      d.setUTCMonth(
        d.getUTCMonth() + 1
      );
    }

    const vat = mode === "vat";

    const query = vat
      ? user.db
          .collection(
            "financeBooks/stockai/journal"
          )
          .where(
            "date",
            ">=",
            from + "-01"
          )
          .where(
            "date",
            "<",
            d.toISOString().slice(0, 10)
          )
          .select(
            "date",
            "ref",
            "debit",
            "credit",
            "tag",
            "cents"
          )
      : user.db
          .collectionGroup("runs")
          .where(
            "month",
            ">=",
            from
          )
          .where(
            "month",
            "<=",
            to
          )
          .select(
            "rep",
            "month",
            "approvedAt",
            "pay"
          );

    const snap = await query
      .limit(5001)
      .get();

    if (snap.size > 5000) {
      return send(
        {
          error:
            "Select a shorter period. No partial totals."
        },
        409
      );
    }

    const rows = snap.docs.map(doc => {
      const r = doc.data();

      if (
        vat
          ? doc.id !== r.ref
          : doc.ref.path !==
            "payrollStaff/" +
              r.rep +
              "/runs/" +
              r.month
      ) {
        throw Error("Unexpected source");
      }

      return r;
    });

    return send(
      review(
        vat,
        months,
        rows
      )
    );
  } catch {
    return send(
      {
        error:
          "Review source records, Firestore access and the runs month index."
      },
      503
    );
  }
}
