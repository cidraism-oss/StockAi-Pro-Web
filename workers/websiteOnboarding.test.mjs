import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import * as crypto from "node:crypto";
import ts from "typescript";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   MERCHANT ONBOARDING REGRESSION TESTS
   ========================================== */

const fingerprint = (value) =>
  crypto
    .createHash("sha256")
    .update(value)
    .digest("hex");

/* ==========================================
   ISOLATED TEST ENVIRONMENT
   ========================================== */

const env = {
  SHOP_KEY_ENCRYPTION_SECRET:
    crypto.randomBytes(32).toString("hex"),

  PAYSTACK_SECRET_KEY:
    "sk_live_platform",

  VERCEL_ENV:
    "production",

  STOCKAI_PAYMENT_ORIGIN:
    "https://shop.example.org",
};

/* ==========================================
   LOAD APPLICATION SERVICES
   ========================================== */

function load(name, mocks = {}, fetch) {
  const source = readFileSync(
    new URL(
      "../src/lib/" + name + ".ts",
      import.meta.url,
    ),
    "utf8",
  );

  const code = ts.transpileModule(
    source,
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,

        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;

  const exports = {};

  /* APPLICATION DEPENDENCIES */

  const deps = {
    "node:crypto": crypto,

    "./uploadShield": {
      Blocked: Error,
    },

    "@/lib/uploadShield": {
      Blocked: Error,

      fingerprint,
    },

    "@/lib/projectFinance": {
      safeId: Boolean,
    },

    "@/lib/productionAccess": {
      AccessDenied: Error,
    },

    "firebase-admin/firestore": {
      FieldValue: {
        delete: () => undefined,

        serverTimestamp: () => 123,
      },
    },

    "@/lib/fulfilment":
      loadFulfilment,

    ...mocks,
  };

  runInNewContext(code, {
    exports,

    require: (k) => deps[k],

    process: {
      env,
    },

    Buffer,

    URL,

    Response,

    AbortSignal,

    fetch,
  });

  return exports;
}

/* ==========================================
   LOAD FULFILMENT AND PAYMENT SERVICES
   ========================================== */

let loadFulfilment;

loadFulfilment = load("fulfilment");

const provider = load("merchantProvider");

/* ==========================================
   TEST 1
   MERCHANT CREDENTIAL PROTECTION
   ========================================== */

test(
  "credential storage is tied to the correct merchant",
  () => {
    const sealed = provider.protect(
      "A",
      "sk_live_demo",
    );

    /* CORRECT MERCHANT ACCESS */

    assert.equal(
      provider.open("A", sealed),
      "sk_live_demo",
    );

    /* PREVENT DIFFERENT MERCHANT ACCESS */

    assert.throws(() =>
      provider.open("B", sealed),
    );

    /* PREVENT PLATFORM KEY FROM BEING USED */

    assert.equal(
      provider.usable(
        env.PAYSTACK_SECRET_KEY,
      ),
      false,
    );

    /* REJECT TEST CREDENTIALS IN PRODUCTION */

    assert.equal(
      provider.usable("sk_test_demo"),
      false,
    );

    /* ACCEPT APPROPRIATE LIVE CREDENTIALS */

    assert.equal(
      provider.usable("sk_live_demo"),
      true,
    );
  },
);

/* ==========================================
   TEST 2
   PAYMENT RETURN ADDRESS PROTECTION
   ========================================== */

test(
  "return links are restricted to the configured shop origin",
  () => {
    assert.equal(
      provider.callback("../other"),
      undefined,
    );

    const id = "a".repeat(64);

    assert.equal(
      provider.callback(id),

      env.STOCKAI_PAYMENT_ORIGIN +
        "/shop/" +
        id +
        "/return",
    );
  },
);

/* ==========================================
   MERCHANT TRANSACTION TEST ENVIRONMENT
   ========================================== */

function fixture({
  mode = "live",
  cancelled = false,
  status = "success",
  amount = 60000,
} = {}) {
  const owner = "merchant";

  const project = "shop";

  const id = "order";

  const code = fingerprint(
    JSON.stringify([
      owner,
      project,
    ]),
  );

  const reference =
    "shop-" + "b".repeat(32);

  const key =
    "sk_" + mode + "_demo";

  const email =
    "buyer@example.org";

  const currency = "ZAR";

  /* ========================================
     PAYMENT REFERENCE RECORD
     ======================================== */

  const record = {
    code,

    owner,

    project,

    id,

    mode,

    email,

    currency,

    total: 60000,

    keyId: fingerprint(key),

    started: Date.now(),

    reconcileAt: 1,
  };

  /* ========================================
     CUSTOMER ORDER DETAILS
     ======================================== */

  const detail = {
    paymentReference: reference,

    email,

    status: cancelled
      ? "cancelled"
      : "requested",

    fulfilment: {
      method: "Delivery",
    },
  };

  /* ========================================
     SIMULATED PAYMENT GATEWAY RESPONSE
     ======================================== */

  const gateway = {
    status,

    reference,

    currency,

    amount,

    domain: mode,

    customer: {
      email,
    },
  };

  const writes = [];

  /* DOCUMENT SNAPSHOT */

  const snap = (d) => ({
    exists: true,

    data: () => d,

    get: (k) => d[k],
  });

  /* DOCUMENT REFERENCE */

  function doc(path) {
    return {
      path,

      get: () => snap(record),

      collection: (k) =>
        collection(path + "/" + k),
    };
  }

  /* COLLECTION REFERENCE */

  function collection(path) {
    return {
      doc: (k) =>
        doc(path + "/" + k),

      where: () => ({
        limit: () => ({
          get: async () => ({
            docs: [
              {
                id: reference,

                ref: doc(
                  "shopPaymentReferences/" +
                    reference,
                ),
              },
            ],

            size: 1,
          }),
        }),
      }),
    };
  }

  /* ========================================
     SIMULATED FIRESTORE DATABASE
     ======================================== */

  const db = {
    doc,

    collection,

    runTransaction: (fn) =>
      fn({
        get: () => snap(record),

        getAll: () => [
          snap({
            totalMinor: 60000,

            currency,
          }),

          snap(detail),
        ],

        create: (ref, d) =>
          writes.push([
            ref.path,
            d,
          ]),

        update: (ref, d) =>
          Object.assign(
            ref.path.endsWith("/checkout")
              ? detail
              : record,

            d,
          ),
      }),
  };

  /* ========================================
     MERCHANT PAYMENT RECONCILIATION
     ======================================== */

  const api = load(
    "merchantReconciliation",

    {
      "@/lib/store": {
        database: () => db,
      },

      "./merchantProvider": {
        merchant: async () => key,
      },
    },

    async (url, options) => {
      /* VERIFY PAYSTACK REQUEST ADDRESS */

      assert.equal(
        url,

        "https://api.paystack.co/transaction/verify/" +
          reference,
      );

      /* VERIFY MERCHANT CREDENTIAL USAGE */

      assert.equal(
        options.headers.Authorization,

        "Bearer " + key,
      );

      return {
        ok: true,

        json: async () => ({
          status: true,

          data: gateway,
        }),
      };
    },
  );

  /* ========================================
     AVAILABLE TEST OPERATIONS
     ======================================== */

  return {
    verify: () =>
      api.verify(
        code,

        key,

        reference,
      ),

    reconcile: api.reconcile,

    detail,

    record,

    mail: () =>
      writes
        .filter(([path]) =>
          path.startsWith("shopMail/"),
        )
        .map(
          ([, data]) => data.role,
        ),
  };
}

/* ==========================================
   TEST 3
   AUTOMATIC PAYMENT RECONCILIATION
   AND DUPLICATE EMAIL PROTECTION
   ========================================== */

test(
  "reconciliation followed by a webhook sends one set of order notifications",
  async () => {
    const f = fixture();

    /* AUTOMATIC PAYMENT RECONCILIATION */

    await f.reconcile();

    /* SIMULATE SUBSEQUENT PAYMENT WEBHOOK */

    await f.verify();

    /* PAYMENT MUST REMAIN VERIFIED */

    assert.equal(
      f.record.verified,
      true,
    );

    assert.equal(
      f.detail.paymentStatus,
      "paid",
    );

    /* ONLY ONE SET OF NOTIFICATIONS */

    assert.deepEqual(
      f.mail(),
      [
        "buyer",

        "owner",

        "courier",
      ],
    );
  },
);

/* ==========================================
   TEST 4
   CANCELLED AND TEST PAYMENT PROTECTION
   ========================================== */

test(
  "test payments and payments after cancellation never dispatch parcels",
  async () => {
    for (const opts of [
      {
        mode: "test",
      },

      {
        cancelled: true,
      },
    ]) {
      const f = fixture(opts);

      await f.verify();

      assert.equal(
        f.detail.paymentStatus,

        opts.cancelled
          ? "paid_after_cancellation"
          : "test_verified",
      );

      /* PREVENT FULFILMENT NOTIFICATIONS */

      assert.deepEqual(
        f.mail(),
        [],
      );
    }
  },
);

/* ==========================================
   TEST 5
   INCOMPLETE AND INCORRECT PAYMENTS
   ========================================== */

test(
  "incomplete payments and incorrect amounts cannot fulfil orders",
  async () => {
    /* SIMULATE PENDING PAYMENT */

    const pending = fixture({
      status: "pending",
    });

    await pending.reconcile();

    /* FUTURE RECONCILIATION REQUIRED */

    assert.ok(
      pending.record.reconcileAt >
        Date.now(),
    );

    /* PAYMENT MUST REMAIN UNVERIFIED */

    assert.equal(
      pending.record.verified,
      undefined,
    );

    /* SIMULATE INCORRECT PAYMENT AMOUNT */

    const wrong = fixture({
      amount: 1,
    });

    await assert.rejects(
      wrong.verify(),
    );

    /* PREVENT ORDER NOTIFICATIONS */

    assert.deepEqual(
      wrong.mail(),
      [],
    );
  },
);

/* ==========================================
   TEST 6
   OUTSTANDING PAYMENT ESCALATION
   ========================================== */

test(
  "unresolved payments leave automatic checks for manual review",
  async () => {
    const f = fixture();

    /* SIMULATE AN OVERDUE PAYMENT */

    f.record.started -= 90000000;

    await f.reconcile();

    /* REQUIRE MANUAL INVESTIGATION */

    assert.equal(
      f.record.manualReview,
      true,
    );

    /* DO NOT RELEASE ORDER NOTIFICATIONS */

    assert.deepEqual(
      f.mail(),
      [],
    );
  },
);
