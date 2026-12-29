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
  verifyWebsitePayment
} from "@/lib/websitePayment";

/* ==========================================
   STOCKAI-PRO
   AUTOMATED PAYMENT RETURN VERIFICATION
   ========================================== */

export const runtime = "nodejs";

/* ==========================================
   PRIVATE CUSTOMER RESPONSE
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
   VERIFY RETURNING CUSTOMER PAYMENT
   ========================================== */

export async function POST(req: Request) {
  try {
    /* VERIFY CUSTOMER IDENTITY */

    const user = await identity(req);

    if (user?.role !== "customer") {
      throw new AccessDenied();
    }

    /* READ LIMITED RETURN REQUEST */

    const {
      reference
    } = await readJson(
      req,
      2048
    );

    /* ======================================
       VALIDATE STOCKAI PAYMENT REFERENCE
       ====================================== */

    const match =
      typeof reference === "string" &&
      /^stockai-web-([a-f0-9]{64})-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.exec(
        reference
      );

    if (!match) {
      return reply(
        {
          message:
            "Invalid transaction reference."
        },
        400
      );
    }

    /* ======================================
       IDENTIFY ORIGINAL CUSTOMER AGREEMENT
       ====================================== */

    const id =
      "brief-" + match[1];

    /* ======================================
       VERIFY PAYMENT THROUGH THE EXISTING
       SERVER-SIDE PAYSTACK PAYMENT ENGINE

       The reference supplied by the browser
       must match the stored payment record.
       ====================================== */

    const result =
      await verifyWebsitePayment(
        user.db,
        id,
        user.uid,
        reference
      );

    /* ======================================
       RETURN VERIFIED PAYMENT INFORMATION
       ====================================== */

    return reply({
      ...result,
      id
    });
  } catch (e) {
    /* CUSTOMER OR TRANSACTION MISMATCH */

    if (e instanceof AccessDenied) {
      return reply(
        {
          message:
            "Check the payment link and sign in with the purchasing account."
        },
        403
      );
    }

    /* CONTROLLED PAYMENT ERROR */

    if (e instanceof Blocked) {
      return reply(
        {
          message: e.message
        },
        e.status
      );
    }

    /* TEMPORARY PAYMENT SERVICE FAILURE */

    return reply(
      {
        message:
          "Verification is unavailable. Check again before paying."
      },
      503
    );
  }
}
