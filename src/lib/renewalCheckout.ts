import "server-only";

import { isIP } from "node:net";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  cookieToken,
  sessionCookie
} from "./identity";

import {
  Blocked,
  fingerprint
} from "./uploadShield";

import {
  checkAccount
} from "./productionAccess";

import {
  issuePurchase,
  checkPurchase
} from "./purchaseVerification";

import {
  deliverCode
} from "./verificationDelivery";

import {
  source
} from "./websiteRenewals";

import {
  cycle
} from "./renewalCalendar";

/* ==========================================
   STOCKAI-PRO SECURE RENEWAL CHECKOUT
   ========================================== */

function checkout(value: unknown) {
  if (typeof value !== "string") {
    throw Error();
  }

  const url = new URL(value);

  if (
    url.origin !== "https://checkout.paystack.com" ||
    url.username ||
    url.password ||
    url.pathname === "/"
  ) {
    throw Error();
  }

  return url.href;
}

/* ==========================================
   CREATE OR RESUME VERIFIED CHECKOUT
   ========================================== */

export async function renewalCheckout(
  db: Firestore,
  req: Request,
  uid: string,
  email: string,
  invoice: string,
  amount: number,
  action: "send" | "start",
  code: unknown
) {
  const token = cookieToken(
    req,
    sessionCookie
  );

  const key =
    process.env.PAYSTACK_SECRET_KEY;

  /* Validate live payment configuration. */

  if (
    !token ||
    !key?.startsWith("sk_live_") ||

    process.env.CORE_WEBSITE_CHECKOUT !== "live" ||

    process.env.CORE_TEST_CUSTOMER_UID === uid
  ) {
    throw new Blocked(
      "Renewal checkout is unavailable.",
      503
    );
  }

  /* Validate the customer return address. */

  const origin = new URL(
    process.env.STOCKAI_PAYMENT_ORIGIN || ""
  );

  if (
    origin.protocol !== "https:" ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
  ) {
    throw Error();
  }

  const id = invoice.slice(0, 64);

  const reference =
    "stockai-renew-" + invoice;

  const ref = db.doc(
    "coreWebsiteRenewalInvoices/" +
    invoice
  );

  const buyer =
    email.trim().toLowerCase();

  const ip = req.headers
    .get("x-vercel-forwarded-for")
    ?.split(",")[0]
    .trim();

  /* ========================================
     VALIDATE THE SUBSCRIPTION AND INVOICE
     ======================================== */

  const task = await db.runTransaction(
    async tx => {
      await checkAccount(
        db,
        tx,
        uid
      );

      const [
        cfg,
        plan,
        row
      ] = await tx.getAll(
        db.doc("settings/coreEngines"),

        db.doc(
          "coreWebsiteRenewals/" + id
        ),

        ref
      );

      const b = row.data();

      const a = plan.data();

      if (
        !a ||
        !b ||
        a.owner !== uid ||
        b.owner !== uid
      ) {
        throw new Blocked(
          "Invoice unavailable.",
          403
        );
      }

      const c = cycle(b.start);

      const now = Date.now();

      /* ====================================
         COMMERCIAL AND BILLING VALIDATION
         ==================================== */

      if (
        cfg.get("websiteRenewals") !== true ||

        a.paused === true ||

        a.invoice !== invoice ||

        a.start !== c.start ||

        invoice !== id + "-" + c.month ||

        b.end !== c.end ||

        b.dueBefore !== c.start ||

        now < c.issue ||

        now >= c.end ||

        b.status !== "open" ||

        b.reviewId !== id ||

        b.mode !== "live" ||

        b.currency !== "ZAR" ||

        b.amountCents !== amount ||

        a.monthly !== amount ||

        !Number.isSafeInteger(amount) ||

        amount <= 0
      ) {
        throw new Blocked(
          "Refresh billing or contact support for this period.",
          409
        );
      }

      /* Verify the original website purchase. */

      const s = await source(
        db,
        tx,
        id
      );

      if (
        s.owner !== uid ||

        s.monthly !== amount ||

        s.digest !== b.digest ||

        a.digest !== s.digest ||

        s.job !== b.job ||

        s.project !== b.project ||

        s.project !== a.project
      ) {
        throw new Blocked(
          "Check billing details.",
          409
        );
      }

      /* ====================================
         PREVENT UNCERTAIN DUPLICATE CHECKOUTS
         ==================================== */

      if (
        b.reference !== undefined &&

        (
          b.reference !== reference ||

          b.email !== buyer ||

          !b.checkoutUrl
        )
      ) {
        throw new Blocked(
          "Checkout already started. Check status or contact support.",
          409
        );
      }

      /* ====================================
         BIND OTP TO EXACT RENEWAL PURCHASE
         ==================================== */

      const binding = fingerprint(
        JSON.stringify([
          "renewal-v1",

          uid,

          email,

          fingerprint(token),

          invoice,

          s.project,

          s.digest,

          amount,

          "ZAR",

          c.start,

          c.end
        ])
      );

      const challenge =
        "renewal-" + binding;

      /* ====================================
         ISSUE CUSTOMER VERIFICATION CODE
         ==================================== */

      if (action === "send") {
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

        return {
          kind: "send",

          mail: await issuePurchase(
            db,
            tx,
            challenge,
            binding,
            email,
            ip || "local"
          )
        } as const;
      }

      /* ====================================
         VERIFY AND CONSUME OTP
         ==================================== */

      const valid = await checkPurchase(
        db,
        tx,
        challenge,
        binding,
        code
      );

      if (!valid) {
        return {
          kind: "invalid"
        } as const;
      }

      tx.delete(valid);

      /* Resume an existing verified checkout. */

      if (b.reference === reference) {
        return {
          kind: "resume",

          url:
            checkout(b.checkoutUrl)
        } as const;
      }

      /* Reserve the payment before contacting
         the external provider. */

      tx.update(
        ref,

        {
          reference,

          email:
            buyer,

          checkoutStartedAt:
            now
        }
      );

      return {
        kind: "new"
      } as const;
    }
  );

  /* ========================================
     PROCESS VERIFICATION RESULT
     ======================================== */

  if (task.kind === "invalid") {
    throw new Blocked(
      "Invalid or expired verification code.",
      422
    );
  }

  if (task.kind === "send") {
    try {
      await deliverCode(
        email,
        task.mail.code,
        task.mail.key
      );
    } catch {
      throw new Blocked(
        "Email unconfirmed. Wait a minute before retrying.",
        503
      );
    }

    return {
      sent: true
    };
  }

  if (task.kind === "resume") {
    return {
      url: task.url
    };
  }

  /* ========================================
     INITIALISE PAYSTACK RENEWAL PAYMENT
     ======================================== */

  const response = await fetch(
    "https://api.paystack.co/transaction/initialize",

    {
      method: "POST",

      cache: "no-store",

      redirect: "error",

      signal:
        AbortSignal.timeout(15000),

      headers: {
        Authorization:
          "Bearer " + key,

        "Content-Type":
          "application/json"
      },

      body: JSON.stringify({
        reference,

        email:
          buyer,

        amount,

        currency:
          "ZAR",

        callback_url:
          origin.origin +
          "/customer-portal?renewal=" +
          invoice
      })
    }
  );

  const result =
    await response.json();

  if (
    !response.ok ||

    result.status !== true ||

    result.data?.reference !== reference
  ) {
    throw Error();
  }

  const url = checkout(
    result.data.authorization_url
  );

  /* ========================================
     SAVE VERIFIED CHECKOUT DESTINATION
     ======================================== */

  return db.runTransaction(
    async tx => {
      const [
        row,
        plan,
        cfg
      ] = await tx.getAll(
        ref,

        db.doc(
          "coreWebsiteRenewals/" + id
        ),

        db.doc(
          "settings/coreEngines"
        )
      );

      if (
        row.get("reference") !== reference ||

        row.get("owner") !== uid ||

        row.get("amountCents") !== amount
      ) {
        throw Error();
      }

      /* Payment may already have settled. */

      if (
        row.get("status") === "paid"
      ) {
        return {
          paid: true
        };
      }

      if (
        row.get("status") !== "open" ||

        plan.get("invoice") !== invoice ||

        plan.get("paused") === true ||

        cfg.get("websiteRenewals") !== true ||

        Date.now() >= row.get("end")
      ) {
        throw Error();
      }

      tx.update(
        ref,

        {
          checkoutUrl:
            url
        }
      );

      return {
        url
      };
    }
  );
}
