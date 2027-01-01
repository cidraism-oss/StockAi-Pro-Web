import {
  database
} from "@/lib/store";

import {
  expireOne,
  queue
} from "@/lib/stockReservation";

export const dynamic = "force-dynamic";

export const runtime = "nodejs";

export const maxDuration = 60;

const reply = (
  body: object,
  status = 200
) =>
  Response.json(
    body,
    {
      status,

      headers: {
        "Cache-Control": "no-store"
      }
    }
  );

export async function GET(
  req: Request
) {
  const secret =
    process.env.CRON_SECRET;

  if (
    !secret ||

    req.headers.get("authorization") !==
      "Bearer " + secret
  ) {
    return reply(
      {
        state: "unauthorized"
      },
      401
    );
  }

  try {
    const db = database();

    const page = await db
      .collection(queue)
      .where("due", ">=", 0)
      .where("due", "<=", Date.now())
      .orderBy("due")
      .limit(25)
      .get();

    let expired = 0;

    let failed = 0;

    for (
      let i = 0;
      i < page.size;
      i += 5
    ) {
      await Promise.all(
        page.docs
          .slice(i, i + 5)
          .map(async row => {
            try {
              const result =
                await expireOne(
                  db,
                  row.ref
                );

              if (
                result === "expired"
              ) {
                expired++;
              }
            } catch {
              failed++;
            }
          })
      );
    }

    return reply(
      {
        checked: page.size,

        expired,

        failed
      },

      failed ? 503 : 200
    );
  } catch {
    return reply(
      {
        state: "unavailable"
      },
      503
    );
  }
}
