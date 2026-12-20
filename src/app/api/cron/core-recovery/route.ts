import {
  database
} from "@/lib/store";

import {
  sweep
} from "@/lib/coreRecovery";

import {
  recoverCredits
} from "@/lib/creditWallet";

import {
  sweepShield
} from "@/lib/shieldIncidents";

export const dynamic =
  "force-dynamic";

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

  try {
    const db = database();

    const [
      jobs,

      credits,

      incidents
    ] = await Promise.allSettled([
      sweep(db),

      recoverCredits(db),

      sweepShield(db)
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

    const shield =
      incidents.status === "fulfilled"

        ? incidents.value

        : {
            errors: 1,

            warnings: [
              "Monitoring unavailable"
            ]
          };

    const failed =
      builds.errors ||

      wallet.errors ||

      shield.errors ||

      shield.warnings.length;

    return Response.json(
      {
        ...builds,

        credits: wallet,

        shield
      },

      {
        headers,

        status:
          failed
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
