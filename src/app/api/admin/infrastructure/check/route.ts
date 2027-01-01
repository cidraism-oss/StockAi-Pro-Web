import {
  identity
} from "@/lib/identity";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  isService
} from "@/lib/infrastructure";

import {
  checkService
} from "@/lib/infrastructureProbes";

export const runtime = "nodejs";

const reply = (
  data: object,
  status = 200
) =>
  Response.json(
    data,
    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );

export async function POST(
  req: Request
) {
  try {
    const u =
      await identity(req);

    if (
      u?.role !== "admin" ||

      !process.env.STOCKAI_OWNER_UID ||

      u.uid !==
        process.env.STOCKAI_OWNER_UID ||

      (
        req.headers.has(
          "sec-fetch-site"
        ) &&

        req.headers.get(
          "sec-fetch-site"
        ) !== "same-origin"
      )
    ) {
      return reply({}, 403);
    }

    const body =
      await readJson(
        req,
        1024
      );

    if (
      Object.keys(body).length !== 1 ||

      !isService(body.service)
    ) {
      return reply({}, 400);
    }

    const service = body.service;

    const passed =
      await checkService(
        u.db,
        service
      );

    return reply({
      service,
      passed
    });
  } catch (e) {
    return reply(
      {},
      e instanceof Blocked
        ? e.status
        : 503
    );
  }
}
