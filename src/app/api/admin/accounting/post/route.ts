import {
  identity
} from "../../../../../lib/identity";

import {
  postFinance
} from "../../../../../lib/financePosting";

export const runtime = "nodejs";

function send(
  body: unknown,
  status = 200
) {
  return Response.json(
    body,
    {
      status,
      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );
}

export async function POST(
  req: Request
) {
  try {
    const user = await identity(req);

    if (
      user?.role !== "admin" ||
      user.uid !==
        process.env.STOCKAI_OWNER_UID
    ) {
      return send(
        {
          error: "Owner only"
        },
        403
      );
    }

    const body = await req
      .json()
      .catch(() => null);

    if (
      !body ||
      typeof body.id !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(
        body.id
      ) ||
      Object.keys(body).length !== 1
    ) {
      return send(
        {
          error:
            "Supply only an event ID"
        },
        400
      );
    }

    const result = await postFinance(
      user.db,
      body.id
    );

    return send(result);
  } catch {
    return send(
      {
        error:
          "Posting unconfirmed. Review the event and retry the same ID."
      },
      409
    );
  }
}
