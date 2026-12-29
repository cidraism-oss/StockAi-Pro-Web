import "server-only";

import { randomUUID } from "node:crypto";

import {
  FieldValue,
  type Firestore
} from "firebase-admin/firestore";

import {
  AccessDenied,
  checkAccount
} from "./productionAccess";

import {
  Blocked
} from "./uploadShield";

import {
  safeId
} from "./projectFinance";

/* ==========================================
   STOCKAI-PRO
   WEBSITE BUILD PAYMENT ENGINE
   ========================================== */

type Mode = "test" | "live";

type Payment = {
  id: string;
  uid: string;
  project: string;
  digest: string;
  amount: number;
  email: string;
  mode: Mode;
  reference: string;

  state:
    | "initialising"
    | "pending"
    | "verified";

  url?: string;
};

/* ==========================================
   VERIFIED PAYMENT RETURN ADDRESS
   ========================================== */

function returnUrl() {
  const origin =
    process.env.STOCKAI_PAYMENT_ORIGIN?.trim();

  try {
    if (!origin) {
      throw Error();
    }

    const url = new URL(origin);

    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      throw Error();
    }

    return (
      url.origin +
      "/website-payment/return"
    );
  } catch {
    throw new Blocked(
      "Payment return address is not configured.",
      503
    );
  }
}

/* ==========================================
   VERIFY PAYSTACK OPERATING MODE
   ========================================== */

function keyFor(mode: Mode) {
  const key =
    process.env.PAYSTACK_SECRET_KEY;

  if (
    !key?.startsWith(
      "sk_" + mode + "_"
    )
  ) {
    throw new Blocked(
      "Payment provider unavailable.",
      503
    );
  }

  return key;
}

/* ==========================================
   PAYSTACK SERVER COMMUNICATION
   ========================================== */

async function paystack(
  mode: Mode,
  path: string,
  body?: object
) {
  const response = await fetch(
    "https://api.paystack.co/transaction/" +
      path,
    {
      method: body ? "POST" : "GET",

      redirect: "error",

      cache: "no-store",

      signal:
        AbortSignal.timeout(15000),

      headers: {
        Authorization:
          "Bearer " + keyFor(mode),

        "Content-Type":
          "application/json"
      },

      body: body
        ? JSON.stringify(body)
        : undefined
    }
  );

  const result = await response.json();

  if (
    !response.ok ||
    result?.status !== true ||
    !result.data
  ) {
    throw new Blocked(
      "Paystack result unavailable. Check payment status.",
      503
    );
  }

  return result.data;
}

/* ==========================================
   VERIFY PAYSTACK CHECKOUT ADDRESS
   ========================================== */

function checkoutUrl(value: string) {
  const url = new URL(value);

  if (
    url.origin !==
      "https://checkout.paystack.com" ||
    url.username ||
    url.password ||
    url.pathname === "/"
  ) {
    throw new Blocked(
      "Invalid checkout address.",
      502
    );
  }

  return url.href;
}

/* ==========================================
   VERIFY ORIGINAL CUSTOMER AGREEMENT
   ========================================== */

function matches(
  a: FirebaseFirestore.DocumentData | undefined,
  p: Payment
) {
  return (
    a?.owner === p.uid &&

    a?.digest === p.digest &&

    a?.terms?.id === p.id &&

    a?.receipt?.id === p.id &&

    a.terms.engine === "website" &&

    a.terms.currency === "ZAR" &&

    a.terms.mode === p.mode &&

    a.receipt.mode === p.mode &&

    a.receipt.project === p.project &&

    safeId(p.project) &&

    a.terms.price === p.amount &&

    a.receipt.price === p.amount &&

    Number.isSafeInteger(p.amount) &&

    p.amount > 0 &&

    /^[a-f0-9]{64}$/.test(p.digest)
  );
}

/* ==========================================
   INITIALISE WEBSITE BUILD PAYMENT
   ========================================== */

export async function startWebsitePayment(
  db: Firestore,
  uid: string,
  email: string,
  id: string
) {
  const mode: Mode =
    process.env.CORE_TEST_CUSTOMER_UID === uid
      ? "test"
      : "live";

  /* VERIFY PAYMENT ACTIVATION SWITCH */

  if (
    process.env.CORE_WEBSITE_CHECKOUT !== mode
  ) {
    throw new Blocked(
      "Website checkout is disabled.",
      409
    );
  }

  /* VERIFY PROVIDER CREDENTIALS */

  keyFor(mode);

  /* VERIFY AUTOMATED RETURN ADDRESS */

  const callback = returnUrl();

  const ref = db.doc(
    "coreWebsitePayments/" + id
  );

  /* GENERATE UNIQUE PAYMENT REFERENCE */

  const reference =
    "stockai-web-" +
    id.slice(6) +
    "-" +
    randomUUID();

  /* ========================================
     RESERVE PAYMENT TRANSACTION
     ======================================== */

  const payment = await db.runTransaction(
    async (tx) => {
      await checkAccount(
        db,
        tx,
        uid
      );

      const [
        agreement,
        saved,
        platform,
        engines
      ] = await tx.getAll(
        db.doc(
          "coreAgreements/" + id
        ),

        ref,

        db.doc("settings/platform"),

        db.doc("settings/coreEngines")
      );

      const a = agreement.data();

      /* VERIFY AGREEMENT OWNERSHIP */

      if (
        !a ||
        a.owner !== uid
      ) {
        throw new AccessDenied();
      }

      /* VERIFY PLATFORM OPERATING STATUS */

      if (
        !platform.exists ||
        platform.get("maintenance") === true ||
        engines.get("core") !== true ||
        engines.get("website") !== true
      ) {
        throw new Blocked(
          "Website checkout paused.",
          409
        );
      }

      /* READ ACCEPTED PRICE FROM FIREBASE */

      const p: Payment = {
        id,

        uid,

        email:
          email.trim().toLowerCase(),

        mode,

        reference,

        project:
          a.receipt?.project,

        amount:
          a.terms?.price,

        digest:
          a.digest,

        state:
          "initialising"
      };

      /* VERIFY ACCEPTED COMMERCIAL TERMS */

      if (!matches(a, p)) {
        throw new Blocked(
          "Review the accepted website quote.",
          409
        );
      }

      /* ====================================
         PREVENT DUPLICATE PAYMENTS
         ==================================== */

      if (saved.exists) {
        const old =
          saved.data() as Payment;

        if (
          old.id !== id ||
          old.mode !== mode ||
          !matches(a, old) ||
          old.email !== p.email
        ) {
          throw new Blocked(
            "Payment record requires review.",
            409
          );
        }

        /* ALREADY PAID */

        if (old.state === "verified") {
          return old;
        }

        /* VERIFY EXISTING AGREEMENT STATUS */

        if (
          a.paymentStatus !== (
            mode === "test"
              ? "test_only"
              : "unverified"
          )
        ) {
          throw new Blocked(
            "Check the existing payment.",
            409
          );
        }

        /* RETURN EXISTING CHECKOUT */

        if (
          old.state === "pending" &&
          old.url
        ) {
          return old;
        }

        throw new Blocked(
          "Checkout already started. Check status before retrying.",
          409
        );
      }

      /* VERIFY AGREEMENT IS UNPAID */

      if (
        a.paymentStatus !== (
          mode === "test"
            ? "test_only"
            : "unverified"
        )
      ) {
        throw new Blocked(
          "Agreement is not awaiting payment.",
          409
        );
      }

      /* CREATE PAYMENT RESERVATION */

      tx.create(ref, {
        ...p,

        createdAt:
          FieldValue.serverTimestamp()
      });

      return p;
    }
  );

  /* ========================================
     RETURN EXISTING PAYMENT IF AVAILABLE
     ======================================== */

  if (payment.state === "verified") {
    return {
      verified: true,
      mode
    };
  }

  if (payment.url) {
    return {
      url:
        checkoutUrl(payment.url),

      mode
    };
  }

  /* ========================================
     INITIALISE PAYSTACK TRANSACTION

     Paystack redirects the customer to the
     configured payment return page following
     successful checkout.
     ======================================== */

  const data = await paystack(
    mode,
    "initialize",
    {
      reference,

      amount:
        payment.amount,

      callback_url:
        callback,

      currency:
        "ZAR",

      email:
        payment.email
    }
  );

  /* VERIFY PROVIDER REFERENCE */

  if (data.reference !== reference) {
    throw new Blocked(
      "Checkout reference mismatch.",
      502
    );
  }

  const url = checkoutUrl(
    data.authorization_url
  );

  /* ========================================
     STORE CONFIRMED CHECKOUT ADDRESS
     ======================================== */

  return db.runTransaction(
    async (tx) => {
      const saved = await tx.get(ref);

      if (
        saved.get("reference") !== reference
      ) {
        throw new AccessDenied();
      }

      /* PAYMENT MAY ALREADY BE VERIFIED */

      if (
        saved.get("state") === "verified"
      ) {
        return {
          verified: true,
          mode
        };
      }

      if (
        saved.get("state") !==
          "initialising"
      ) {
        throw new Blocked(
          "Check payment status.",
          409
        );
      }

      tx.update(ref, {
        state: "pending",

        url
      });

      return {
        url,
        mode
      };
    }
  );
}

/* ==========================================
   VERIFY WEBSITE BUILD PAYMENT

   Supports manual customer verification
   and automated payment return verification.
   ========================================== */

export async function verifyWebsitePayment(
  db: Firestore,
  id: string,
  uid: string,
  expectedReference?: string
) {
  const ref = db.doc(
    "coreWebsitePayments/" + id
  );

  const p = (
    await ref.get()
  ).data() as Payment | undefined;

  /* ========================================
     VERIFY PAYMENT OWNERSHIP AND REFERENCE
     ======================================== */

  if (
    !p ||
    p.uid !== uid ||
    p.id !== id ||
    (
      expectedReference !== undefined &&
      p.reference !== expectedReference
    )
  ) {
    throw new AccessDenied();
  }

  /* VALIDATE STORED TRANSACTION REFERENCE */

  if (
    ![
      "test",
      "live"
    ].includes(p.mode) ||
    !/^stockai-web-[a-f0-9]{64}-[a-f0-9-]{36}$/.test(
      p.reference
    ) ||
    !p.reference.startsWith(
      "stockai-web-" +
      id.slice(6) +
      "-"
    )
  ) {
    throw new Blocked(
      "Invalid payment record.",
      409
    );
  }

  /* PREVENT REPEATED VERIFICATION */

  if (p.state === "verified") {
    return {
      verified: true,
      mode: p.mode
    };
  }

  if (
    ![
      "initialising",
      "pending"
    ].includes(p.state)
  ) {
    throw new AccessDenied();
  }

  /* ========================================
     REQUEST PAYSTACK CONFIRMATION
     ======================================== */

  const data = await paystack(
    p.mode,
    "verify/" + p.reference
  );

  if (data.status !== "success") {
    throw new Blocked(
      "Payment not confirmed. Check again before paying.",
      409
    );
  }

  /* ========================================
     VERIFY PAYMENT DETAILS
     ======================================== */

  if (
    data.reference !== p.reference ||
    data.domain !== p.mode ||
    data.currency !== "ZAR" ||
    data.amount !== p.amount ||
    typeof data.customer?.email !==
      "string" ||
    data.customer.email
      .trim()
      .toLowerCase() !== p.email
  ) {
    throw new Blocked(
      "Payment details require review. Do not pay again.",
      409
    );
  }

  const agreement = db.doc(
    "coreAgreements/" + id
  );

  /* ========================================
     ATOMIC PAYMENT CONFIRMATION
     ======================================== */

  return db.runTransaction(
    async (tx) => {
      const [
        saved,
        accepted
      ] = await tx.getAll(
        ref,
        agreement
      );

      const a = accepted.data();

      /* VERIFY AGREEMENT HAS NOT CHANGED */

      if (
        !matches(a, p) ||
        saved.get("reference") !==
          p.reference ||
        saved.get("uid") !== uid ||
        saved.get("mode") !== p.mode ||
        saved.get("email") !== p.email ||
        saved.get("amount") !== p.amount ||
        saved.get("digest") !== p.digest ||
        saved.get("project") !== p.project
      ) {
        throw new Blocked(
          "Agreement changed. Contact support before paying again.",
          409
        );
      }

      /* REPEATED CALLBACK PROTECTION */

      if (
        saved.get("state") === "verified"
      ) {
        return {
          verified: true,
          mode: p.mode
        };
      }

      if (
        ![
          "initialising",
          "pending"
        ].includes(saved.get("state")) ||
        a?.paymentStatus !== (
          p.mode === "test"
            ? "test_only"
            : "unverified"
        )
      ) {
        throw new Blocked(
          "Payment requires reconciliation.",
          409
        );
      }

      const now =
        FieldValue.serverTimestamp();

      /* UPDATE PAYMENT RECORD */

      tx.update(ref, {
        state:
          "verified",

        verifiedAt:
          now,

        url:
          FieldValue.delete()
      });

      /* ====================================
         UPDATE LIVE CUSTOMER AGREEMENT

         Test payments cannot activate
         live production development.
         ==================================== */

      if (p.mode === "live") {
        tx.update(agreement, {
          paymentStatus:
            "verified",

          paymentReference:
            p.reference,

          paymentVerifiedAt:
            now,

          "receipt.status":
            "Payment verified. Awaiting development."
        });
      }

      return {
        verified: true,
        mode: p.mode
      };
    }
  );
}
