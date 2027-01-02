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
  revisionCheckout
} from "@/lib/revisionCheckout";

import {
  settleRevision
} from "@/lib/revisionSettlement";

/* ==========================================
   STOCKAI-PRO CUSTOMER PORTAL
   WEBSITE REVISION PAYMENT API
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
   PROCESS PAYMENT ACTION
   ========================================== */

export async function POST(
  req: Request
) {
  try {
    /* ======================================
       VERIFY CUSTOMER SESSION
       ====================================== */

    const u =
      await identity(req);

    if (
      u?.role !== "customer" ||

      req.headers.get(
        "sec-fetch-site"
      ) !== "same-origin"
    ) {
      throw new AccessDenied();
    }

    /* ======================================
       READ PAYMENT REQUEST
       ====================================== */

    const {
      action,

      project,

      key,

      amount,

      code,

      confirmed
    } = await readJson(
      req,

      2048
    );

    /* ======================================
       VERIFY REVISION IDENTIFIER
       ====================================== */

    if (
      typeof key !== "string" ||

      !/^[a-f0-9]{64}$/.test(key)
    ) {
      throw new Blocked(
        "Invalid request."
      );
    }

    /* ======================================
       VERIFY PREVIOUS PAYMENT
       ====================================== */

    if (action === "verify") {
      return reply(
        await settleRevision(
          u.db,

          u.uid,

          "stockai-revision-" + key
        )
      );
    }

    /* ======================================
       VALIDATE CHECKOUT DETAILS
       ====================================== */

    if (
      (
        action !== "send" &&
        action !== "start"
      ) ||

      typeof project !== "string" ||

      !/^project-[a-f0-9]{64}$/.test(
        project
      ) ||

      !Number.isSafeInteger(amount) ||

      amount < 1 ||

      (
        action === "start" &&

        confirmed !== true
      )
    ) {
      throw new Blocked(
        "Review your checkout."
      );
    }

    /* ======================================
       ISSUE CODE OR INITIALISE CHECKOUT
       ====================================== */

    return reply(
      await revisionCheckout(
        u.db,

        req,

        u.uid,

        u.email,

        project,

        key,

        amount,

        action,

        code
      )
    );
  } catch (e) {
    /* ======================================
       VALIDATION ERRORS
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
       PAYMENT OR SERVICE ERRORS
       ====================================== */

    return reply(
      {
        message:
          "Payment unconfirmed. Check status before retrying."
      },

      e instanceof AccessDenied
        ? 403
        : 503
    );
  }
}
