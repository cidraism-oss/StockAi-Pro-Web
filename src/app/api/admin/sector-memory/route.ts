import {
  identity
} from "@/lib/identity";

import {
  sectorReport
} from "@/lib/sectorMemory";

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
      return send({}, 403);
    }

    const mode = new URL(
      req.url
    ).searchParams.get("mode");

    if (
      mode !== "test" &&
      mode !== "live"
    ) {
      return send({}, 400);
    }

    return send({
      mode,

      rows:
        await sectorReport(
          user.db,
          mode
        )
    });
  } catch {
    return send({}, 503);
  }
}
