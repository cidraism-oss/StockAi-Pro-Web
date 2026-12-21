import { identity } from "@/lib/identity";

import {
  dayKey,
  summary
} from "@/lib/previewInsights.mjs";

const send = (
  body: unknown,
  status = 200
) =>
  Response.json(
    body,
    {
      status,

      headers: {
        "Cache-Control": "private, no-store"
      }
    }
  );

export async function GET(req: Request) {
  try {
    const user = await identity(req);

    if (
      user?.role !== "admin" ||

      !process.env.STOCKAI_OWNER_UID ||

      user.uid !== process.env.STOCKAI_OWNER_UID
    ) {
      return send({}, 403);
    }

    const mode = new URL(
      req.url
    ).searchParams.get("mode");

    if (
      mode !== "test" &&
      mode !== "live"
    ) {
      return send({}, 400);
    }

    const now = Date.now();

    const dates = Array.from(
      {
        length: 14
      },

      (_, i) =>
        dayKey(
          now - (14 - i) * 86400000
        )
    );

    const docs = await user.db.getAll(
      ...dates.map(
        d =>
          user.db.doc(
            "corePreviewInsights/" +
              mode +
              "-" +
              d
          )
      )
    );

    const days = docs.map(
      d => d.data()
    );

    return send({
      mode,

      from: dates[7],

      to: dates[13],

      previousFrom: dates[0],

      previousTo: dates[6],

      current: summary(
        days.slice(7)
      ),

      previous: summary(
        days.slice(0, 7)
      ),

      recorded: days.filter(Boolean).length
    });

  } catch {
    return send({}, 503);
  }
}
