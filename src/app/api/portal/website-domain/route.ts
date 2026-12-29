import {
  identity
} from "@/lib/identity";

import {
  AccessDenied
} from "@/lib/productionAccess";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  websiteDomain
} from "@/lib/websiteDomain";

/* ==========================================
   STOCKAI-PRO
   CUSTOMER WEBSITE DOMAIN API
   ========================================== */

function reply(
  data: object,
  status = 200
) {
  return Response.json(
    data,

    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );
}

/* ==========================================
   AUTHENTICATED DOMAIN MANAGEMENT
   ========================================== */

export async function POST(req: Request) {
  try {
    /* VERIFY CUSTOMER IDENTITY */

    const user = await identity(req);

    if (user?.role !== "customer") {
      throw new AccessDenied();
    }

    /* READ CONTROLLED REQUEST BODY */

    const {
      id,
      action,
      host,
      confirm
    } = await readJson(
      req,
      2048
    );

    /* ======================================
       VERIFY CUSTOMER REQUEST
       ====================================== */

    if (
      typeof id !== "string" ||

      ![
        "status",
        "save"
      ].includes(action) ||

      (
        action === "save" &&
        (
          confirm !== true ||

          typeof host !== "string"
        )
      )
    ) {
      return reply(
        {
          error:
            "Invalid domain request."
        },
        400
      );
    }

    /* ======================================
       RETRIEVE OR SAVE WEBSITE DOMAIN
       ====================================== */

    return reply(
      await websiteDomain(
        user.db,

        id,

        user.uid,

        action === "save"
          ? host
          : undefined
      )
    );
  } catch (e) {
    /* UNAUTHORISED DOMAIN REQUEST */

    if (e instanceof AccessDenied) {
      return reply(
        {
          error:
            "Domain setup unavailable for this account."
        },
        403
      );
    }

    /* CONTROLLED DOMAIN VALIDATION ERROR */

    if (e instanceof Blocked) {
      return reply(
        {
          error: e.message
        },
        e.status
      );
    }

    /* TEMPORARY DOMAIN SERVICE ERROR */

    return reply(
      {
        error:
          "Domain setup unavailable. Please try again."
      },
      503
    );
  }
}
