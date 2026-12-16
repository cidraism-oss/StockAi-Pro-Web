import {
  database
} from "@/lib/store";

import {
  sweep
} from "@/lib/coreRecovery";

export const dynamic =
  "force-dynamic";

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
        status: 401
      }
    );
  }

  try {
    const counts = await sweep(
      database()
    );

    return Response.json(
      counts,

      {
        status:
          counts.errors
            ? 503
            : 200,

        headers: {
          "Cache-Control":
            "no-store"
        }
      }
    );
  } catch {
    return Response.json(
      {
        error:
          "Recovery unavailable"
      },

      {
        status: 503
      }
    );
  }
}
