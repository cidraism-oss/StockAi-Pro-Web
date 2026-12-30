import { safeId } from "@/lib/projectFinance";
import { Blocked } from "@/lib/uploadShield";

import {
  createHmac,
  randomUUID,
  timingSafeEqual
} from "node:crypto";

import {
  FieldValue
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  database
} from "@/lib/store";

import {
  AccessDenied,
  orderAccess
} from "@/lib/productionAccess";

import {
  fingerprint,
  readBody,
  readJson
} from "@/lib/uploadShield";

/* ==========================================
   STOCKAI-PRO
   MERCHANT PAYMENT PROCESSING
   ========================================== */

function orderTotals(
  order: FirebaseFirestore.DocumentSnapshot,
  items: FirebaseFirestore.QuerySnapshot
) {
  const currency = order.get("currency");
  const total = order.get("totalMinor");

  const invalid = () =>
    new Blocked(
      "Check order lines and total.",
      409
    );

  if (
    !order.exists ||
    !items.size ||
    items.size > 25 ||
    typeof currency !== "string" ||
    !/^[A-Z]{3}$/.test(currency) ||
    !Number.isSafeInteger(total) ||
    total < 0
  ) {
    throw invalid();
  }

  let sum = 0;

  for (const row of items.docs) {
    const q = row.get("quantity");
    const unit = row.get("unitMinor");

    if (
      row.get("orderId") !== order.id ||
      !safeId(row.get("productId")) ||
      !Number.isSafeInteger(q) ||
      q < 1 ||
      !Number.isSafeInteger(unit) ||
      unit < 0
    ) {
      throw invalid();
    }

    sum += q * unit;

    if (!Number.isSafeInteger(sum)) {
      throw invalid();
    }
  }

  if (sum !== total) {
    throw invalid();
  }

  return {
    currency,
    total
  };
}

/* ==========================================
   PRIVATE API RESPONSES
   ========================================== */

const reply = (
  body: object,
  status = 200
) =>
  Response.json(body, {
    status,

    headers: {
      "Cache-Control": "private, no-store"
    }
  });

/* ==========================================
   MERCHANT ACCOUNT CONFIGURATION
   ========================================== */

function merchant(code: string) {
  if (!/^[a-f0-9]{64}$/.test(code)) {
    throw new AccessDenied();
  }

  const key =
    process.env["SHOP_PAYSTACK_" + code];

  if (
    !key ||
    !/^sk_(live|test)_[a-zA-Z0-9]+$/.test(key) ||
    key === process.env.PAYSTACK_SECRET_KEY ||
    (
      key.startsWith("sk_test_") &&
      process.env.VERCEL_ENV === "production"
    )
  ) {
    throw new Blocked(
      "Merchant payments are unavailable. Order requests remain open.",
      503
    );
  }

  return key;
}

/* ==========================================
   PAYSTACK SERVER COMMUNICATION
   ========================================== */

async function paystack(
  key: string,
  path: string,
  payload?: object
) {
  const res = await fetch(
    "https://api.paystack.co/transaction/" + path,
    {
      method: payload ? "POST" : "GET",

      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json"
      },

      body: payload
        ? JSON.stringify(payload)
        : undefined,

      redirect: "error",

      cache: "no-store",

      signal: AbortSignal.timeout(10000)
    }
  );

  const result = await res.json();

  if (
    !res.ok ||
    result.status !== true ||
    !result.data
  ) {
    throw new Blocked(
      "Check the transaction in Paystack before retrying.",
      502
    );
  }

  return result.data;
}

/* ==========================================
   VALIDATE PAYMENT CHECKOUT ADDRESS
   ========================================== */

function checkUrl(value: unknown) {
  if (
    typeof value !== "string" ||
    !/^https:\/\/checkout\.paystack\.com\/[A-Za-z0-9_-]+$/.test(value)
  ) {
    throw new Blocked(
      "Invalid checkout address.",
      502
    );
  }

  return value;
}

/* ==========================================
   PAYMENT VERIFICATION
   ========================================== */

async function verify(
  code: string,
  key: string,
  reference: string
) {
  if (!/^shop-[0-9a-f]{32}$/.test(reference)) {
    throw new AccessDenied();
  }

  const db = database();

  const ref = db.doc(
    "shopPaymentReferences/" + reference
  );

  const record = await ref.get();

  if (
    !record.exists ||
    record.get("code") !== code
  ) {
    throw new AccessDenied();
  }

  const data = await paystack(
    key,
    "verify/" + reference
  );

  const mode =
    key.startsWith("sk_live_")
      ? "live"
      : "test";

  /* VERIFY THE ORIGINAL PAYMENT DETAILS */

  if (
    data.reference !== reference ||
    data.domain !== mode ||
    record.get("mode") !== mode ||
    data.amount !== record.get("total") ||
    data.currency !== record.get("currency") ||
    data.customer?.email?.toLowerCase() !==
      record.get("email")
  ) {
    throw new Blocked(
      "Payment details do not match. Check Paystack.",
      409
    );
  }

  if (data.status !== "success") {
    return reply(
      {
        message:
          "Payment not verified. Check Paystack before fulfilment."
      },
      409
    );
  }

  /* ========================================
     ATOMIC PAYMENT RECONCILIATION
     ======================================== */

  await db.runTransaction(async tx => {
    const entry = await tx.get(ref);

    const {
      owner,
      project,
      id
    } = entry.data() ?? {};

    if (
      !safeId(owner) ||
      !safeId(project) ||
      !safeId(id) ||
      fingerprint(
        JSON.stringify([owner, project])
      ) !== code ||
      entry.get("code") !== code ||
      entry.get("total") !== data.amount ||
      entry.get("currency") !== data.currency ||
      entry.get("email") !== record.get("email")
    ) {
      throw new AccessDenied();
    }

    const root = db.doc(
      "tenants/" +
      owner +
      "/projects/" +
      project +
      "/environments/live-production"
    );

    const order = root
      .collection("orders")
      .doc(id);

    const info = order
      .collection("_private")
      .doc("checkout");

    const [
      header,
      detail
    ] = await tx.getAll(
      order,
      info
    );

    if (
      detail.get("paymentReference") !== reference ||
      detail.get("email")?.toLowerCase() !==
        entry.get("email") ||
      header.get("totalMinor") !== data.amount ||
      header.get("currency") !== data.currency
    ) {
      throw new Blocked(
        "Order changed. Review payment manually.",
        409
      );
    }

    /* PREVENT DUPLICATE PAYMENT PROCESSING */

    if (entry.get("verified")) {
      return;
    }

    const now =
      FieldValue.serverTimestamp();

    const paymentStatus =
      mode === "test"
        ? "test_verified"
        : detail.get("status") === "cancelled"
          ? "paid_after_cancellation"
          : "paid";

    /* UPDATE THE PRIVATE ORDER RECORD */

    tx.update(info, {
      paymentStatus,

      paymentVerifiedAt: now
    });

    /* UPDATE THE PAYMENT REFERENCE */

    tx.update(ref, {
      verified: true,

      verifiedAt: now
    });

    /* RECORD THE PAYMENT AUDIT EVENT */

    tx.create(
      root.collection("auditEvents").doc(),

      {
        actor: "paystack",

        target: "orders/" + id,

        action: "shop_payment_verified",

        reference,

        paymentStatus,

        createdAt: now
      }
    );
  });

  return reply({
    message:
      mode === "test"
        ? "Test verified. No money received."
        : "Payment verified. Refresh order details."
  });
}

/* ==========================================
   MERCHANT PAYMENT API
   ========================================== */

export async function POST(req: Request) {
  try {
    const hook = new URL(req.url)
      .searchParams.get("merchant");

    /* ======================================
       AUTOMATIC PAYSTACK WEBHOOK
       ====================================== */

    if (hook !== null) {
      const key = merchant(hook);

      const raw = await readBody(
        req,
        "application/json",
        524288
      );

      const signature =
        req.headers.get(
          "x-paystack-signature"
        ) || "";

      const expected = createHmac(
        "sha512",
        key
      )
        .update(raw)
        .digest();

      if (
        !/^[a-f0-9]{128}$/i.test(signature) ||
        !timingSafeEqual(
          expected,
          Buffer.from(signature, "hex")
        )
      ) {
        throw new AccessDenied();
      }

      const event = JSON.parse(
        raw.toString("utf8")
      );

      if (
        event.event !== "charge.success" ||
        !/^shop-[a-f0-9]{32}$/.test(
          event.data?.reference
        )
      ) {
        return reply({
          received: true
        });
      }

      return await verify(
        hook,
        key,
        event.data.reference
      );
    }

    /* ======================================
       AUTHENTICATE MERCHANT
       ====================================== */

    const user = await identity(req);

    if (user?.role !== "customer") {
      throw new AccessDenied();
    }

    const {
      uid,
      db
    } = user;

    const {
      project,
      id,
      action
    } = await readJson(req, 4096);

    if (
      !safeId(project) ||
      !safeId(id) ||
      !["link", "verify"].includes(action)
    ) {
      throw new Blocked(
        "Invalid order."
      );
    }

    const code = fingerprint(
      JSON.stringify([uid, project])
    );

    const key = merchant(code);

    const candidate =
      "shop-" +
      randomUUID().replaceAll("-", "");

    /* ======================================
       PREPARE PAYMENT TRANSACTION
       ====================================== */

    const state = await db.runTransaction(
      async tx => {
        const {
          root
        } = await orderAccess(
          db,
          tx,
          uid,
          uid,
          project
        );

        const order = root
          .collection("orders")
          .doc(id);

        const info = order
          .collection("_private")
          .doc("checkout");

        const [
          header,
          detail
        ] = await tx.getAll(
          order,
          info
        );

        const email = detail
          .get("email")
          ?.toLowerCase();

        if (
          !header.exists ||
          !email ||
          !detail.get("release")
        ) {
          throw new AccessDenied();
        }

        const reference =
          detail.get("paymentReference");

        /* MANUAL PAYMENT VERIFICATION */

        if (action === "verify") {
          if (!reference) {
            throw new Blocked(
              "No payment link created yet."
            );
          }

          return {
            reference
          };
        }

        /* ONLY CONFIRMED ORDERS QUALIFY */

        if (
          detail.get("status") !== "confirmed" ||
          !["unpaid", "pending"].includes(
            detail.get("paymentStatus")
          )
        ) {
          throw new Blocked(
            "Only confirmed unpaid orders qualify.",
            409
          );
        }

        /* VALIDATE ORIGINAL ORDER TOTALS */

        const items = await tx.get(
          root
            .collection("orderItems")
            .where("orderId", "==", id)
            .limit(26)
        );

        const {
          total,
          currency
        } = orderTotals(
          header,
          items
        );

        if (
          !total ||
          currency !== "ZAR"
        ) {
          throw new Blocked(
            "Online payment requires a positive ZAR total."
          );
        }

        /* ==================================
           REUSE EXISTING PAYMENT REFERENCE
           ================================== */

        if (reference) {
          const existing = await tx.get(
            db.doc(
              "shopPaymentReferences/" +
              reference
            )
          );

          if (
            existing.get("code") !== code ||
            existing.get("id") !== id ||
            existing.get("total") !== total ||
            existing.get("currency") !== currency ||
            existing.get("email") !== email ||
            existing.get("verified") ||
            existing.get("keyId") !== fingerprint(key)
          ) {
            throw new AccessDenied();
          }

          if (!existing.get("url")) {
            if (
              Date.now() -
              existing.get("started") <
              60000
            ) {
              throw new Blocked(
                "Checkout pending. Wait one minute before retrying.",
                409
              );
            }

            tx.update(existing.ref, {
              started: Date.now()
            });

            return {
              reference,

              ref: existing.ref,

              email,

              total,

              currency
            };
          }

          return {
            reference,

            url: checkUrl(
              existing.get("url")
            )
          };
        }

        /* ==================================
           CREATE NEW PAYMENT REFERENCE
           ================================== */

        const ref = db.doc(
          "shopPaymentReferences/" +
          candidate
        );

        tx.create(ref, {
          owner: uid,

          project,

          id,

          code,

          mode:
            key.startsWith("sk_test_")
              ? "test"
              : "live",

          keyId: fingerprint(key),

          started: Date.now(),

          email,

          total,

          currency,

          createdAt:
            FieldValue.serverTimestamp()
        });

        tx.update(info, {
          paymentReference: candidate,

          paymentStatus: "pending"
        });

        return {
          reference: candidate,

          ref,

          total,

          currency,

          email
        };
      }
    );

    /* ======================================
       MANUAL VERIFICATION REQUEST
       ====================================== */

    if (action === "verify") {
      return await verify(
        code,
        key,
        state.reference
      );
    }

    /* ======================================
       INITIALISE PAYSTACK CHECKOUT
       ====================================== */

    let url = state.url;

    if (state.ref) {
      const data = await paystack(
        key,
        "initialize",

        {
          amount: state.total,

          currency: state.currency,

          email: state.email,

          reference: state.reference
        }
      );

      if (data.reference !== state.reference) {
        throw new Blocked(
          "Invalid transaction reference.",
          502
        );
      }

      url = checkUrl(
        data.authorization_url
      );

      await state.ref.update({
        url
      });
    }

    return reply({
      reference: state.reference,

      url,

      test: key.startsWith("sk_test_")
    });

  } catch (e) {
    if (e instanceof Blocked) {
      return reply(
        {
          message: e.message
        },
        e.status
      );
    }

    if (e instanceof AccessDenied) {
      return reply(
        {
          message:
            "Payment access denied."
        },
        403
      );
    }

    return reply(
      {
        message:
          "Payment result uncertain. Check Paystack and verify the original order."
      },
      503
    );
  }
}
