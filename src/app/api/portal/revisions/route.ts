import {
  identity
} from "@/lib/identity";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  AccessDenied
} from "@/lib/productionAccess";

import {
  liveRequest
} from "@/lib/liveRevisionRequest";

/* ==========================================
   STOCKAI-PRO CUSTOMER PORTAL
   WEBSITE REVISION REQUEST API
   ========================================== */

const reply = (
  body: object,

  status = 200
) =>
  Response.json(
    body,

    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );

/* ==========================================
   PROCESS CUSTOMER REVISION REQUEST
   ========================================== */

export async function POST(
  req: Request
) {
  try {
    /* ======================================
       VERIFY CUSTOMER AUTHENTICATION
       ====================================== */

    const user =
      await identity(req);

    if (
      user?.role !== "customer" ||

      req.headers.get(
        "sec-fetch-site"
      ) !== "same-origin"
    ) {
      throw new AccessDenied();
    }

    /* ======================================
       VALIDATE REQUEST PAYLOAD
       ====================================== */

    const b = await readJson(
      req,

      8192
    );

    if (
      typeof b.project !== "string" ||

      !/^project-[a-f0-9]{64}$/.test(
        b.project
      )
    ) {
      throw new Blocked(
        "Choose a paid website."
      );
    }

    /* ======================================
       EXECUTE REVISION MANAGEMENT ACTION
       ====================================== */

    return reply(
      await liveRequest(
        user.db,

        user.uid,

        b.project,

        b
      )
    );
  } catch (e) {
    /* ======================================
       CUSTOMER INPUT ERRORS
       ====================================== */

    if (e instanceof Blocked) {
      return reply(
        {
          message:
            e.message
        },

        e.status
      );
    }

    /* ======================================
       ACCESS AND SERVICE ERRORS
       ====================================== */

    return reply(
      {
        message:
          "Unable to verify the live website."
      },

      e instanceof AccessDenied
        ? 403
        : 503
    );
  }
}
