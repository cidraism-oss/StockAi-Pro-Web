import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   PAYMENT AND FINANCIAL REGRESSION TESTS
   ========================================== */

const source = readFileSync(
  new URL(
    "../src/lib/websitePayment.ts",
    import.meta.url,
  ),
  "utf8",
);

const code = ts.transpileModule(source, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;

/* ==========================================
   PAYMENT TEST ENVIRONMENT
   ========================================== */

function setup(mode = "live") {
  const id = "brief_" + "a".repeat(64);

  const uid = "buyer";

  const project = "website";

  const digest = "b".repeat(64);

  const reference =
    "stockai-web-" +
    id.slice(6) +
    "-11111111-1111-4111-8111-111111111111";

  /* PAYMENT RECORD */

  const payment = {
    id,
    uid,
    mode,
    reference,
    project,
    digest,

    state: "pending",

    amount: 49900,

    email: "buyer@example.com",
  };

  /* CUSTOMER AGREEMENT */

  const agreement = {
    owner: uid,

    digest,

    terms: {
      id,
      engine: "website",
      currency: "ZAR",
      mode,
      price: 49900,
    },

    receipt: {
      id,
      mode,
      project,
      price: 49900,
    },

    paymentStatus:
      mode === "live"
        ? "unverified"
        : "test_only",
  };

  /* SIMULATED PAYSTACK RESPONSE */

  const gateway = {
    status: "success",

    domain: mode,

    reference,

    currency: "ZAR",

    amount: 49900,

    customer: {
      email: payment.email,
    },
  };

  /* SIMULATED DATABASE */

  const rows = new Map([
    [
      "coreWebsitePayments/" + id,
      payment,
    ],

    [
      "coreAgreements/" + id,
      agreement,
    ],
  ]);

  const path = "payments/" + reference;

  /* DOCUMENT SNAPSHOT */

  const snap = (key) => ({
    exists: rows.has(key),

    id: key.split("/").pop(),

    data: () => rows.get(key),

    get: (k) => rows.get(key)?.[k],
  });

  /* DOCUMENT REFERENCE */

  const doc = (key) => ({
    key,

    get: async () => snap(key),
  });

  /* ========================================
     FIRESTORE TRANSACTION SIMULATION
     ======================================== */

  const db = {
    doc,

    collection: (name) => ({
      doc: (key) =>
        doc(name + "/" + key),

      where: (field, op, v) => ({
        limit: (n) => ({
          docs: [...rows.keys()]
            .filter(
              (k) =>
                k.startsWith(name + "/") &&
                rows.get(k)[field] === v,
            )
            .slice(0, n)
            .map(snap),
        }),
      }),
    }),

    runTransaction: async (fn) =>
      fn({
        getAll: async (...refs) =>
          refs.map((r) => snap(r.key)),

        get: async (r) =>
          r.docs ? r : snap(r.key),

        create: (ref, d) => {
          assert.ok(!rows.has(ref.key));

          rows.set(ref.key, d);
        },

        update: (ref, d) =>
          Object.assign(
            rows.get(ref.key),
            d,
          ),
      }),
  };

  const exports = {};

  const date = {
    toMillis: () => 123,
  };

  let calls = 0;

  /* ========================================
     MOCK APPLICATION DEPENDENCIES
     ======================================== */

  const mocks = {
    "server-only": {},

    "node:crypto": {},

    "firebase-admin/firestore": {
      FieldValue: {
        serverTimestamp: () => date,

        delete: () => undefined,
      },
    },

    "./productionAccess": {
      AccessDenied: Error,
    },

    "./uploadShield": {
      Blocked: Error,
    },

    "./projectFinance": {
      safeId: Boolean,
    },
  };

  /* ========================================
     LOAD PAYMENT VERIFICATION SERVICE
     ======================================== */

  runInNewContext(code, {
    exports,

    require: (k) => mocks[k],

    AbortSignal,

    process: {
      env: {
        PAYSTACK_SECRET_KEY:
          "sk_" + mode + "_mock",
      },
    },

    fetch: async (url) => {
      calls++;

      assert.ok(
        url.endsWith(
          "/verify/" + reference,
        ),
      );

      return {
        ok: true,

        json: async () => ({
          status: true,

          data: gateway,
        }),
      };
    },
  });

  return {
    rows,

    path,

    payment,

    gateway,

    agreement,

    date,

    calls: () => calls,

    verify: (owner = uid) =>
      exports.verifyWebsitePayment(
        db,
        id,
        owner,
        reference,
      ),
  };
}

/* ==========================================
   TEST 1
   SUCCESSFUL PAYMENT AND DUPLICATE PROTECTION
   ========================================== */

test(
  "verified build appears once in portal rands and admin cents",
  async () => {
    const f = setup();

    await f.verify();

    const row = f.rows.get(f.path);

    assert.equal(
      row.customerId,
      "buyer",
    );

    assert.equal(
      row.amount,
      499,
    );

    assert.equal(
      row.amountCents,
      49900,
    );

    assert.equal(
      row.onceOffCents,
      49900,
    );

    assert.equal(
      row.status,
      "success",
    );

    assert.equal(
      row.paidAt,
      f.date,
    );

    /* REPEAT VERIFICATION */

    await f.verify();

    /* NO DUPLICATE GATEWAY CALL */

    assert.equal(
      f.calls(),
      1,
    );

    /* NO DUPLICATE FINANCIAL RECORD */

    assert.equal(
      f.rows.size,
      3,
    );
  },
);

/* ==========================================
   TEST 2
   TEST PAYMENTS MUST NOT CREATE REVENUE
   ========================================== */

test(
  "test checkout never creates platform revenue",
  async () => {
    const f = setup("test");

    await f.verify();

    assert.equal(
      f.payment.state,
      "verified",
    );

    assert.equal(
      f.agreement.paymentStatus,
      "test_only",
    );

    assert.equal(
      f.rows.size,
      2,
    );
  },
);

/* ==========================================
   TEST 3
   PAYMENT HISTORY RECOVERY
   ========================================== */

test(
  "verified callback restores missing history at original verification date",
  async () => {
    const f = setup();

    await f.verify();

    /* SIMULATE MISSING PAYMENT HISTORY */

    f.rows.delete(f.path);

    await f.verify();

    /* PRESERVE ORIGINAL PAYMENT DATE */

    assert.equal(
      f.rows.get(f.path).createdAt,
      f.date,
    );

    /* PREVENT DUPLICATE VERIFICATION */

    assert.equal(
      f.calls(),
      1,
    );
  },
);

/* ==========================================
   TEST 4
   CUSTOMER PAYMENT OWNERSHIP
   ========================================== */

test(
  "another customer's payment record cannot be overwritten",
  async () => {
    const f = setup();

    f.rows.set(
      "payments/legacy",
      {
        customerId: "other",

        reference:
          f.payment.reference,
      },
    );

    await assert.rejects(
      f.verify(),
      /conflict/,
    );

    assert.equal(
      f.payment.state,
      "pending",
    );

    assert.equal(
      f.rows.has(f.path),
      false,
    );
  },
);

/* ==========================================
   TEST 5
   PAYMENT VALIDATION AND FRAUD PREVENTION
   ========================================== */

test(
  "ownership, amount, currency, state and email must match",
  async () => {
    const wrong = setup();

    /* INCORRECT CUSTOMER */

    await assert.rejects(
      wrong.verify("other"),
    );

    assert.equal(
      wrong.calls(),
      0,
    );

    /* INVALID GATEWAY RESPONSES */

    for (const override of [
      {
        amount: 1,
      },

      {
        status: "failed",
      },

      {
        currency: "USD",
      },

      {
        domain: "test",
      },

      {
        customer: {
          email: "other@example.com",
        },
      },
    ]) {
      const f = setup();

      Object.assign(
        f.gateway,
        override,
      );

      await assert.rejects(
        f.verify(),
      );

      assert.equal(
        f.rows.size,
        2,
      );

      assert.equal(
        f.payment.state,
        "pending",
      );
    }
  },
);

/* ==========================================
   LOAD SUPER ADMIN FINANCIAL ROUTE
   ========================================== */

const route = ts.transpileModule(
  readFileSync(
    new URL(
      "../src/app/api/admin/website-integrations/route.ts",
      import.meta.url,
    ),
    "utf8",
  ),
  {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  },
).outputText;

/* ==========================================
   FINANCIAL REVIEW TEST ENVIRONMENT
   ========================================== */

function reviewCase(uid = "owner") {
  const digest = "b".repeat(64);

  const id = "website-" + digest;

  /* FINANCIAL EVENT */

  const event = {
    reviewStatus: "pending",

    reference: "ref",

    at: 123,

    cents: 11500,

    vatCents: 1500,

    taxMode: "vat_inclusive_15",

    invoiceNumber: "WEB-1",

    product: "website",

    provider: "paystack",

    kind: "charge",

    mode: "live",

    currency: "ZAR",

    status: "success",

    verified: true,

    agreementId:
      "brief-" + digest,

    invoicePath:
      "coreWebsiteInvoices/" + digest,
  };

  /* MATCHING CUSTOMER INVOICE */

  const invoice = {
    financeEventId: id,

    number: "WEB-1",

    paymentReference: "ref",

    total: 11500,

    taxMode: event.taxMode,

    vat: 1500,

    paidAt: 123,

    owner: "buyer",
  };

  /* MATCHING VERIFIED PAYMENT */

  const payment = {
    verifiedAt: {
      toMillis: () => 123,
    },

    state: "verified",

    mode: "live",

    reference: "ref",

    amount: 11500,

    uid: "buyer",
  };

  let attempts = 0;

  const change = (d) =>
    Object.assign(event, d);

  /* DATABASE SIMULATION */

  const db = {
    collection: () => ({
      doc: () => ({
        id,

        update: change,
      }),
    }),

    doc: (x) => x,

    runTransaction: (fn) =>
      fn({
        get: () => ({
          data: () => event,
        }),

        getAll: () =>
          [invoice, payment].map(
            (d) => ({
              get: (k) => d[k],
            }),
          ),

        update: (r, d) =>
          change(d),
      }),
  };

  const exports = {};

  class Blocked extends Error {
    constructor(msg, status) {
      super(msg);

      this.status = status;
    }
  }

  /* ========================================
     FINANCIAL SERVICE DEPENDENCIES
     ======================================== */

  const mocks = {
    "firebase-admin/firestore": {},

    "@/lib/identity": {
      identity: () => ({
        uid,

        role: "admin",

        db,
      }),
    },

    "@/lib/previewAccess.mjs": {
      hash: () => digest,
    },

    "@/lib/uploadShield": {
      Blocked,

      readJson: (req) =>
        req.json(),
    },

    "@/lib/financePosting": {
      postFinance: () => {
        attempts++;

        /* SIMULATE FIRST POSTING FAILURE */

        if (attempts === 1) {
          throw Error("retry");
        }

        return {
          status: "posted",
        };
      },
    },
  };

  /* LOAD ADMIN ROUTE */

  runInNewContext(route, {
    exports,

    require: (k) => mocks[k],

    URL,

    Response,

    process: {
      env: {
        STOCKAI_OWNER_UID: "owner",
      },
    },
  });

  return {
    event,

    invoice,

    attempts: () => attempts,

    post: (deferred = false) =>
      exports.POST(
        new Request(
          "https://example.org/?section=receipts",
          {
            method: "POST",

            body: JSON.stringify({
              ...event,

              id,

              confirm: true,

              deferred,
            }),
          },
        ),
      ),
  };
}

/* ==========================================
   TEST 6
   SUPER ADMIN FINANCIAL PERMISSIONS
   ========================================== */

test(
  "non-owner admin cannot post website receipts",
  async () => {
    const f = reviewCase("admin");

    assert.equal(
      (await f.post()).status,
      403,
    );

    assert.equal(
      f.attempts(),
      0,
    );
  },
);

/* ==========================================
   TEST 7
   VAT DISCREPANCY PROTECTION
   ========================================== */

test(
  "VAT mismatch prevents approval",
  async () => {
    const f = reviewCase();

    /* SIMULATE INCORRECT VAT RECORD */

    f.invoice.vat = 0;

    assert.equal(
      (await f.post()).status,
      409,
    );

    assert.equal(
      f.attempts(),
      0,
    );
  },
);

/* ==========================================
   TEST 8
   FINANCIAL POSTING RECOVERY
   ========================================== */

test(
  "retry keeps the original recognition choice and blocks repeat approval",
  async () => {
    const f = reviewCase();

    /* INITIAL POSTING FAILURE */

    assert.equal(
      (await f.post(true)).status,
      503,
    );

    assert.equal(
      f.event.taxReviewed,
      true,
    );

    /* PREVENT CHANGES DURING RETRY */

    assert.equal(
      (await f.post(false)).status,
      409,
    );

    /* SUCCESSFUL RETRY */

    assert.equal(
      (await f.post(true)).status,
      200,
    );

    assert.equal(
      f.event.reviewStatus,
      "posted",
    );

    /* PREVENT DUPLICATE POSTING */

    assert.equal(
      (await f.post(true)).status,
      409,
    );

    assert.equal(
      f.attempts(),
      2,
    );
  },
);
