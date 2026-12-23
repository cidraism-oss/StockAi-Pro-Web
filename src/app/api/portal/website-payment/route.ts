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
  startWebsitePayment,

  verifyWebsitePayment
} from "@/lib/websitePayment";

/* ==========================================
   STOCKAI-PRO
   WEBSITE PAYMENT API
   ========================================== */

export const runtime = "nodejs";

/* ==========================================
   PRIVATE PAYMENT RESPONSE
   ========================================== */

function reply(
  data: object,

  status = 200
) {
  return Response.json(data, {
    status,

    headers: {
      "Cache-Control":
        "private, no-store"
    }
  });
}

/* ==========================================
   AUTHENTICATED WEBSITE PAYMENT REQUEST
   ========================================== */

export async function POST(
  req: Request
) {
  try {
    const user = await identity(req);

    /* VERIFY CUSTOMER AUTHENTICATION */

    if (
      user?.role !== "customer" ||

      typeof user.email !== "string" ||

      !user.email.trim()
    ) {
      throw new AccessDenied();
    }

    /* READ LIMITED REQUEST BODY */

    const {
      id,
      action,
      confirm
    } = await readJson(
      req,
      2048
    );

    /* VALIDATE ORIGINAL AGREEMENT ID */

    if (
      typeof id !== "string" ||

      !/^brief-[a-f0-9]{64}$/.test(id)
    ) {
      throw new Blocked(
        "Invalid agreement."
      );
    }

    /* ======================================
       VERIFY EXISTING PAYMENT
       ====================================== */

    if (action === "verify") {
      return reply(
        await verifyWebsitePayment(
          user.db,

          id,

          user.uid
        )
      );
    }

    /* ======================================
       REQUIRE EXPLICIT PAYMENT CONFIRMATION
       ====================================== */

    if (
      action !== "start" ||

      confirm !== true
    ) {
      throw new Blocked(
        "Confirm the accepted website quote first."
      );
    }

    /* ======================================
       INITIALISE WEBSITE BUILD PAYMENT
       ====================================== */

    return reply(
      await startWebsitePayment(
        user.db,

        user.uid,

        user.email,

        id
      )
    );

  } catch (e) {
    /* UNAUTHORISED CUSTOMER */

    if (e instanceof AccessDenied) {
      return reply(
        {
          message:
            "Payment unavailable for this account."
        },
        403
      );
    }

    /* CONTROLLED PAYMENT VALIDATION ERROR */

    if (e instanceof Blocked) {
      return reply(
        {
          message: e.message
        },

        e.status
      );
    }

    /* UNEXPECTED PROVIDER OR DATABASE ERROR */

    return reply(
      {
        message:
          "Unable to confirm the result. Check status before paying again."
      },
      503
    );
  }
}
