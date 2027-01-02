import {
  database
} from "@/lib/store";

import {
  reconcileRevisions
} from "@/lib/reconcileRevisions";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   SCHEDULED REVISION PAYMENT PROCESSING
   ========================================== */

export const dynamic =
  "force-dynamic";

export const maxDuration =
  60;

/* ==========================================
   PROCESS OUTSTANDING REVISION PAYMENTS
   ========================================== */

export async function GET(
  req: Request
) {
  /* ========================================
     AUTHORISE SCHEDULED SERVICE
     ======================================== */

  const secret =
    process.env.CRON_SECRET;

  if (
    !secret ||

    req.headers.get("authorization") !==
      "Bearer " + secret
  ) {
    return Response.json(
      {
        error:
          "Denied"
      },

      {
        status: 403
      }
    );
  }

  try {
    const db =
      database();

    /* ======================================
       CHECK PAYMENT FEATURE ACTIVATION
       ====================================== */

    const settings = await db.doc(
      "settings/coreEngines"
    ).get();

    if (
      settings.get(
        "websiteRevisionCheckout"
      ) !== true
    ) {
      return Response.json({
        enabled: false
      });
    }

    /* ======================================
       VERIFY PAYMENT PROVIDER AVAILABILITY
       ====================================== */

    if (
      !process.env.PAYSTACK_SECRET_KEY
        ?.startsWith("sk_live_")
    ) {
      throw Error();
    }

    /* ======================================
       EXECUTE RECONCILIATION
       ====================================== */

    return Response.json(
      await reconcileRevisions(
        db
      )
    );
  } catch {
    return Response.json(
      {
        error:
          "Reconciliation unavailable."
      },

      {
        status: 503
      }
    );
  }
}
