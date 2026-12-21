import {
  database
} from "@/lib/store";

import {
  verifyNextDemo
} from "@/lib/demoVerification";

export const dynamic =
  "force-dynamic";

export const runtime =
  "nodejs";

const headers = {
  "Cache-Control":
    "no-store"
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

  const mode = new URL(
    req.url
  ).searchParams.get(
    "mode"
  );

  if (
    mode !== "test" &&
    mode !== "live"
  ) {
    return Response.json(
      {
        error:
          "Specify test or live mode"
      },
      {
        status: 400,

        headers
      }
    );
  }

  try {
    const state =
      await verifyNextDemo(
        database(),

        mode
      );

    return Response.json(
      {
        mode,

        state
      },
      {
        headers
      }
    );
  } catch {
    return Response.json(
      {
        error:
          "Verification unavailable"
      },
      {
        status: 503,

        headers
      }
    );
  }
}
