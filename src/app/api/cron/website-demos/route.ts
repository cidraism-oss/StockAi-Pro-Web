import {
  database
} from "@/lib/store";

import {
  queueWebsiteDemos
} from "@/lib/demoQueue";

export const dynamic =
  "force-dynamic";

export const runtime =
  "nodejs";

const headers = {
  "Cache-Control": "no-store"
};

export async function GET(
  req: Request
) {
  const secret =
    process.env.CRON_SECRET;

  if (
    !secret ||

    req.headers.get(
      "authorization"
    ) !== "Bearer " + secret
  ) {
    return new Response(
      null,
      {
        status: 401,

        headers
      }
    );
  }

  try {
    const result =
      await queueWebsiteDemos(
        database()
      );

    return Response.json(
      result,
      {
        headers
      }
    );
  } catch {
    return Response.json(
      {
        error:
          "Demo queue unavailable"
      },
      {
        status: 503,

        headers
      }
    );
  }
}
