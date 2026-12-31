import {
  processDomainQueue,
  inviteRegistrants
} from "@/lib/websiteOnboarding";

import {
  database
} from "@/lib/store";

export const maxDuration = 55;

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,
) {
  if (
    !process.env.CRON_SECRET ||

    req.headers.get("authorization") !==
      "Bearer " + process.env.CRON_SECRET
  )
    return Response.json(
      {
        ok: false,
      },
      {
        status: 403,
      },
    );

  try {
    const db = database();

    const [
      processed,
      domains
    ] = await Promise.all([
      inviteRegistrants(db),

      processDomainQueue(db),
    ]);

    return Response.json({
      ok: true,

      processed,

      domains,
    });

  } catch {
    return Response.json(
      {
        ok: false,
      },
      {
        status: 503,
      },
    );
  }
}
