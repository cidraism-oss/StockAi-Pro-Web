import {
  isIP
} from "node:net";

import {
  identity
} from "@/lib/identity";

import {
  AccessDenied,
  checkAccount
} from "@/lib/productionAccess";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  startWebsitePayment,
  verifyWebsitePayment
} from "@/lib/websitePayment";

import {
  paymentGate
} from "@/lib/websitePaymentGate";

import {
  websiteChallenge
} from "@/lib/verificationChallenge";

import {
  deliverCode
} from "@/lib/verificationDelivery";

export const runtime = "nodejs";

/* ==========================================
   PRIVATE WEBSITE PAYMENT RESPONSE
   ========================================== */

const reply = (
  data: object,
  status = 200
) =>
  Response.json(
    data,
    {
      status,

      headers: {
        "Cache-Control": "private, no-store"
      }
    }
  );

/* ==========================================
   AUTHENTICATED WEBSITE PAYMENT API
   ========================================== */

export async function POST(req: Request) {
  try {
    const site = req.headers.get(
      "sec-fetch-site"
    );

    if (
      site &&
      site !== "same-origin"
    ) {
      throw new AccessDenied();
    }

    const user = await identity(req);

    if (
      user?.role !== "customer" ||
      !user.email?.trim()
    ) {
      throw new AccessDenied();
    }

    const {
      db,
      uid,
      email
    } = user;

    const {
      id,
      action,
      confirm,
      price,
      version,
      code
    } = await readJson(
      req,
      2048
    );

    if (
      typeof id !== "string" ||
      !/^brief-[a-f0-9]{64}$/.test(id)
    ) {
      throw new Blocked(
        "Invalid agreement."
      );
    }

    /* ======================================
       VERIFY AN EXISTING PAYMENT
       ====================================== */

    if (action === "verify") {
      return reply(
        await verifyWebsitePayment(
          db,
          id,
          uid
        )
      );
    }

    /* Require explicit quotation confirmation. */

    if (
      confirm !== true ||
      !Number.isSafeInteger(price) ||
      !Number.isSafeInteger(version)
    ) {
      throw new Blocked(
        "Confirm the accepted quote first."
      );
    }

    /* ======================================
       ISSUE PURCHASE VERIFICATION CODE
       ====================================== */

    if (action === "send") {
      const ip = req.headers
        .get("x-vercel-forwarded-for")
        ?.split(",")[0]
        .trim();

      if (
        process.env.NODE_ENV === "production" &&
        (
          !ip ||
          !isIP(ip)
        )
      ) {
        throw new Blocked(
          "Verification unavailable.",
          503
        );
      }

      const issued = await db.runTransaction(
        async tx => {
          await checkAccount(
            db,
            tx,
            uid
          );

          const g = (
            await tx.get(
              db.doc(
                "coreAgreements/" + id
              )
            )
          ).data();

          if (
            !g ||
            g.owner !== uid
          ) {
            throw new AccessDenied();
          }

          /* Validate accepted commercial terms. */

          await paymentGate(
            db,
            tx,
            uid,
            email,
            id,
            g,
            price,
            version
          );

          /* Reserve a single-use challenge. */

          return websiteChallenge(
            req,
            uid,
            email,
            id,
            g
          ).issue(
            db,
            tx,
            ip || "local"
          );
        }
      );

      /* Deliver only after transaction commit. */

      try {
        await deliverCode(
          email,
          issued.code,
          issued.key
        );
      } catch {
        throw new Blocked(
          "Email delivery unconfirmed. Wait a minute before retrying.",
          503
        );
      }

      return reply({
        sent: true,

        mode:
          uid === process.env.CORE_TEST_CUSTOMER_UID
            ? "test"
            : "live"
      });
    }

    /* ======================================
       VALIDATE PURCHASE CODE FORMAT
       ====================================== */

    if (
      action !== "start" ||
      typeof code !== "string" ||
      !/^\d{6}$/.test(code)
    ) {
      throw new Blocked(
        "Enter the six-digit email code.",
        422
      );
    }

    /* ======================================
       INITIALISE VERIFIED PAYSTACK CHECKOUT
       ====================================== */

    return reply(
      await startWebsitePayment(
        db,
        uid,
        email,
        id,

        async (tx, g) => {
          /* Recheck approval inside reservation. */

          await paymentGate(
            db,
            tx,
            uid,
            email,
            id,
            g,
            price,
            version
          );

          /* Atomically consume the code. */

          return websiteChallenge(
            req,
            uid,
            email,
            id,
            g
          ).consume(
            db,
            tx,
            code
          );
        }
      )
    );
  } catch (e) {
    if (e instanceof AccessDenied) {
      return reply(
        {
          message:
            "Sign in with the purchasing account."
        },
        403
      );
    }

    if (e instanceof Blocked) {
      return reply(
        {
          message: e.message
        },
        e.status
      );
    }

    return reply(
      {
        message:
          "Check payment status before trying again."
      },
      503
    );
  }
}
