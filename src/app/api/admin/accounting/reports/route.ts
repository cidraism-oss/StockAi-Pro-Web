import {
  identity
} from "../../../../../lib/identity";

import {
  summary,
  ledger
} from "../../../../../lib/reportStore";

export const runtime = "nodejs";

const send = (
  data: unknown,
  status = 200
) =>
  Response.json(data, {
    status,

    headers: {
      "Cache-Control": "private, no-store"
    }
  });

export async function GET(
  req: Request
) {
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

    const month =
      q.get("month") ?? "";

    const start = Number(
      q.get("start")
    );

    if (
      !/^20\d\d-(0[1-9]|1[012])$/.test(
        month
      ) ||
      !Number.isInteger(start) ||
      start < 1 ||
      start > 12
    ) {
      return send(
        {
          error:
            "Check both period fields"
        },
        400
      );
    }

    const book = user.db.doc(
      "financeBooks/stockai"
    );

    if (q.has("at")) {
      return send(
        await ledger(
          book,

          month,

          q.get("at")!,

          q.get("after") ?? ""
        )
      );
    }

    return send(
      await summary(
        book,
        month,
        start
      )
    );
  } catch {
    return send(
      {
        error:
          "Report unavailable. Refresh and check journal, cache and Firebase."
      },
      503
    );
  }
}
