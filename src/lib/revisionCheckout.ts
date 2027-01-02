import "server-only";

import {
  isIP
} from "node:net";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  cookieToken,
  sessionCookie
} from "./identity";

import {
  digest
} from "./knowledgePrivacy";

import {
  Blocked
} from "./uploadShield";

import {
  productionAccess,
  verifiedRelease,
  AccessDenied
} from "./productionAccess";

import {
  issuePurchase,
  checkPurchase
} from "./purchaseVerification";

import {
  deliverCode
} from "./verificationDelivery";

import {
  liveQuote
} from "./liveRevisionQuote";

import {
  checkoutLink,
  gateway
} from "./revisionGateway";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   POST-LAUNCH REVISION CHECKOUT
   ========================================== */

export async function revisionCheckout(
  db: Firestore,

  req: Request,

  uid: string,

  email: string,

  project: string,

  key: string,

  amount: number,

  action: "send" | "start",

  code: unknown
) {
  /* ========================================
     VERIFY CUSTOMER SESSION
     ======================================== */

  const session = cookieToken(
    req,

    sessionCookie
  );

  const buyer =
    email.trim().toLowerCase();

  if (
    !session ||

    !buyer ||

    process.env.CORE_WEBSITE_CHECKOUT !==
      "live" ||

    !process.env.PAYSTACK_SECRET_KEY
      ?.startsWith("sk_live_") ||

    process.env.CORE_TEST_CUSTOMER_UID === uid
  ) {
    throw new Blocked(
      "Checkout unavailable.",

      503
    );
  }

  /* ========================================
     VALIDATE PAYMENT RETURN ORIGIN
     ======================================== */

  const origin = new URL(
    process.env.STOCKAI_PAYMENT_ORIGIN ||
    ""
  );

  if (
    origin.protocol !== "https:" ||

    origin.href !== origin.origin + "/"
  ) {
    throw Error();
  }

  /* ========================================
     CREATE UNIQUE PAYMENT REFERENCE
     ======================================== */

  const reference =
    "stockai-revision-" + key;

  const bill = db.doc(
    "revisionCheckouts/" +
    reference
  );

  const binding = digest([
    "revision-v1",

    uid,

    buyer,

    digest(session),

    project,

    key,

    amount
  ]);

  const id =
    "revision-" + binding;

  /* ========================================
     TRANSACTIONAL CHECKOUT VALIDATION
     ======================================== */

  const task = await db.runTransaction(
    async tx => {
      const {
        root
      } = await productionAccess(
        db,

        tx,

        uid,

        uid,

        project,

        "settings",

        ""
      );

      const plan =
        await verifiedRelease(
          db,

          tx,

          await tx.get(root),

          uid,

          project
        );

      if (!plan) {
        throw new AccessDenied();
      }

      const review =
        plan.get("reviewId");

      const job =
        plan.get("job");

      const source =
        plan.get("sourceDigest");

      const ref = db.doc(
        "liveRevisionRequests/" +

        digest([
          uid,

          project,

          review
        ])
      );

      const [
        row,
        a,
        old,
        cfg
      ] = await tx.getAll(
        ref,

        db.doc(
          "coreAgreements/" + job
        ),

        bill,

        db.doc(
          "settings/coreEngines"
        )
      );

      /* ====================================
         CHECK COMMERCIAL ACTIVATION
         ==================================== */

      if (
        cfg.get(
          "websiteRevisionCheckout"
        ) !== true
      ) {
        throw new Blocked(
          "Revision payments paused.",

          503
        );
      }

      const r = row.data();

      /* ====================================
         VERIFY REVISION OWNERSHIP
         ==================================== */

      if (
        !r ||

        r.owner !== uid ||

        r.project !== project ||

        r.review !== review ||

        r.job !== job ||

        r.key !== key ||

        r.paymentStatus !== "unpaid" ||

        r.executionAuthorised !== false
      ) {
        throw new AccessDenied();
      }

      /* ====================================
         REGENERATE TRUSTED QUOTATION
         ==================================== */

      const quote = liveQuote(
        a.get("terms.pages"),

        r.quote.pages,

        r.quote.note
      );

      if (
        quote.totalCents !== amount ||

        digest([
          uid,

          project,

          review,

          job,

          source,

          r.version,

          quote
        ]) !== key
      ) {
        throw new Blocked(
          "Refresh the quote.",

          409
        );
      }

      /* ====================================
         PREVENT DUPLICATE CHECKOUTS
         ==================================== */

      if (
        old.exists

          ? (
              r.state !== "checkout" ||

              r.reference !== reference ||

              old.get("email") !== buyer ||

              old.get("owner") !== uid ||

              old.get("amount") !== amount ||

              old.get("state") !== "open"
            )

          : r.state !== "requested"
      ) {
        throw new Blocked(
          "Check payment status before retrying.",

          409
        );
      }

      /* ====================================
         ISSUE CUSTOMER VERIFICATION CODE
         ==================================== */

      if (action === "send") {
        const ip =
          req.headers
            .get("x-vercel-forwarded-for")
            ?.split(",")[0]
            .trim();

        if (
          !ip ||
          !isIP(ip)
        ) {
          throw new Blocked(
            "Verification unavailable.",

            503
          );
        }

        return {
          kind: "send",

          mail:
            await issuePurchase(
              db,

              tx,

              id,

              binding,

              buyer,

              ip
            )
        } as const;
      }

      /* ====================================
         CHECK CUSTOMER VERIFICATION CODE
         ==================================== */

      const valid =
        await checkPurchase(
          db,

          tx,

          id,

          binding,

          code
        );

      if (!valid) {
        return {
          kind: "invalid"
        } as const;
      }

      tx.delete(valid);

      /* ====================================
         RESUME EXISTING CHECKOUT
         ==================================== */

      if (old.exists) {
        return {
          kind: "resume",

          url:
            checkoutLink(
              old.get("url")
            )
        } as const;
      }

      /* ====================================
         RESERVE NEW CHECKOUT
         ==================================== */

      tx.create(
        bill,

        {
          owner: uid,

          project,

          job,

          review,

          source,

          key,

          reference,

          email: buyer,

          amount,

          state: "initializing",

          createdAt:
            Date.now()
        }
      );

      tx.update(
        ref,

        {
          state: "checkout",

          reference
        }
      );

      return {
        kind: "new"
      } as const;
    }
  );

  /* ========================================
     HANDLE INVALID VERIFICATION
     ======================================== */

  if (task.kind === "invalid") {
    throw new Blocked(
      "Invalid or expired code.",

      422
    );
  }

  /* ========================================
     SEND VERIFICATION EMAIL
     ======================================== */

  if (task.kind === "send") {
    await deliverCode(
      buyer,

      task.mail.code,

      task.mail.key
    );

    return {
      sent: true
    };
  }

  /* ========================================
     RETURN EXISTING CHECKOUT
     ======================================== */

  if (task.kind === "resume") {
    return {
      reference,

      url: task.url
    };
  }

  /* ========================================
     INITIALISE PAYSTACK TRANSACTION
     ======================================== */

  const data = await gateway(
    reference,

    {
      email: buyer,

      amount,

      currency: "ZAR",

      callback_url:
        origin.origin +

        "/customer-portal/revisions?reference=" +

        reference
    }
  );

  const url = checkoutLink(
    data.authorization_url
  );

  /* ========================================
     STORE VERIFIED CHECKOUT URL
     ======================================== */

  await db.runTransaction(
    async tx => {
      const snap =
        await tx.get(bill);

      if (
        snap.get("state") !== "initializing"
      ) {
        throw Error();
      }

      tx.update(
        bill,

        {
          state: "open",

          url
        }
      );
    }
  );

  return {
    reference,

    url
  };
}
