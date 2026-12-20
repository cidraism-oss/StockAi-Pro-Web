import {
  identity
} from "@/lib/identity";

import {
  shieldReport
} from "@/lib/shieldIncidents";

const headers = {
  "Cache-Control":
    "private, no-store"
};

export async function GET(
  req: Request
) {
  try {
    const user =
      await identity(req);

    if (
      user?.role !== "admin" ||

      !process.env.STOCKAI_OWNER_UID ||

      user.uid !==
        process.env.STOCKAI_OWNER_UID
    ) {
      return new Response(
        null,

        {
          status: 403,

          headers
        }
      );
    }

    const report =
      await shieldReport(
        user.db
      );

    return Response.json(
      report,

      {
        headers
      }
    );
  } catch {
    return new Response(
      null,

      {
        status: 503,

        headers
      }
    );
  }
}
