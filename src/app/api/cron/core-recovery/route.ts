import {
  database
} from "@/lib/store";

import {
  sweep
} from "@/lib/coreRecovery";

import {
  recoverCredits
} from "@/lib/creditWallet";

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

  const headers = {
    "Cache-Control":
      "no-store"
  };

  try {
    const db = database();

    const [
      jobs,
      credits
    ] = await Promise.allSettled([
      sweep(db),

      recoverCredits(db)
    ]);

    const builds =
      jobs.status === "fulfilled"

        ? jobs.value

        : {
            errors: 1
          };

    const wallet =
      credits.status === "fulfilled"

        ? credits.value

        : {
            errors: 1
          };

    return Response.json(
      {
        ...builds,

        credits:
          wallet
      },

      {
        headers,

        status:
          builds.errors ||
          wallet.errors

            ? 503

            : 200
      }
    );
  } catch {
    return Response.json(
      {
        error:
          "Recovery unavailable"
      },

      {
        status: 503,

        headers
      }
    );
  }
}
