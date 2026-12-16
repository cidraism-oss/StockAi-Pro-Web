import {
  identity
} from "../../../../../lib/identity";

import {
  reports
} from "../../../../../lib/financialReports";

import type {
  Entry
} from "../../../../../lib/finance";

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

    const month = q.get("month") ?? "";

    const start = Number(
      q.get("start")
    );

    if (
      !/^20\d\d-(0[1-9]|1[012])$/.test(month) ||
      !Number.isInteger(start) ||
      start < 1 ||
      start > 12
    ) {
      return send(
        {
          error: "Check both period fields"
        },
        400
      );
    }

    const snap = await user.db
      .doc("financeBooks/stockai")
      .collection("journal")
      .select(
        "ref",
        "date",
        "debit",
        "credit",
        "cents"
      )
      .limit(10001)
      .get();

    if (snap.size > 10000) {
      return send(
        {
          error:
            "Over 10,000 entries. Aggregate before reporting."
        },
        409
      );
    }

    const rows = snap.docs.map(d => {
      if (d.id !== d.get("ref")) {
        throw Error("Reference mismatch");
      }

      return d.data() as Entry;
    });

    return send(
      reports(
        rows,
        month,
        start
      )
    );
  } catch {
    return send(
      {
        error:
          "Could not verify the complete journal. Check Firebase and records."
      },
      503
    );
  }
}
