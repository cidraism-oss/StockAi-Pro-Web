import {
  identity
} from "@/lib/identity";

import {
  readJson
} from "@/lib/uploadShield";

import * as api
  from "@/lib/productionAccess";

import {
  previewDecision
} from "@/lib/paidPreviewDecision";

import {
  previewDomain
} from "@/lib/previewAccess.mjs";

export const runtime =
  "nodejs";

export async function POST(
  req: Request
) {
  const headers = {
    "Cache-Control":
      "private, no-store"
  };

  try {
    if (
      req.headers.get(
        "sec-fetch-site"
      ) !== "same-origin"
    ) {
      return new Response(
        null,

        {
          status: 403,

          headers
        }
      );
    }

    const user =
      await identity(req);

    if (
      user?.role !== "customer"
    ) {
      return new Response(
        null,

        {
          status: 403,

          headers
        }
      );
    }

    const input =
      await readJson(
        req,

        4096
      );

    const endpoint =
      input.action === "open"

        ? "https://paid." +
          previewDomain() +
          "/exchange"

        : undefined;

    const result =
      await previewDecision(
        user.db,

        api,

        user.uid,

        input
      );

    return Response.json(
      {
        ...result,

        endpoint
      },

      {
        headers
      }
    );

  } catch {
    return Response.json(
      {
        error:
          "Refresh the revision and try again."
      },

      {
        status: 409,

        headers
      }
    );
  }
}
