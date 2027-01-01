import test from "node:test";

import assert from "node:assert/strict";

import fs from "node:fs";

import ts from "typescript";

import {
  createRequire
} from "node:module";

const req = createRequire(import.meta.url);

/* ==========================================
   WEBSITE CHECKOUT VERIFICATION TEST
   ========================================== */

test(
  "Website checkout checks codes before new and pending links",

  async () => {
    const id = "brief-" + "a".repeat(64);

    const uid = "buyer";

    const email = "buyer@example.org";

    const terms = {
      id,
      mode: "test",
      price: 49900,
      version: 1,
      currency: "ZAR",
      engine: "website"
    };

    const g = {
      owner: uid,
      digest: "b".repeat(64),

      terms,

      receipt: {
        ...terms,
        project: "project",
        acceptedAt: 1
      },

      paymentStatus: "test_only"
    };

    /* ======================================
       SIMULATED FIRESTORE DATABASE
       ====================================== */

    const rows = new Map([
      [
        "coreAgreements/" + id,
        g
      ],

      [
        "settings/platform",
        {}
      ],

      [
        "settings/coreEngines",
        {
          core: true,
          website: true
        }
      ]
    ]);

    const doc = k => ({
      k,

      get: () => ({
        exists: rows.has(k),

        data: () => rows.get(k),

        get: x => rows.get(k)?.[x]
      })
    });

    const tx = {
      get: r => r.get(),

      getAll: (...rs) =>
        rs.map(r => r.get()),

      set: (r, v) =>
        rows.set(r.k, v),

      create: (r, v) => {
        assert(!rows.has(r.k));

        rows.set(r.k, v);
      },

      update: (r, v) =>
        Object.assign(
          rows.get(r.k),
          v
        ),

      delete: r =>
        rows.delete(r.k)
    };

    const db = {
      doc,

      collection: k => ({
        doc: x => doc(k + "/" + x)
      }),

      runTransaction: fn => fn(tx)
    };

    /* ======================================
       TEST-ONLY CONFIGURATION
       ====================================== */

    const env = {
      NODE_ENV: "test",

      CORE_TEST_CUSTOMER_UID: uid,

      CORE_WEBSITE_CHECKOUT: "test",

      STOCKAI_PAYMENT_ORIGIN:
        "https://test.org",

      PAYSTACK_SECRET_KEY:
        "sk_test_local",

      RESEND_API_KEY:
        "fake",

      RESEND_FROM:
        "fake",

      VERIFICATION_SECRET:
        "s".repeat(40),

      VERIFICATION_EMAIL_DAILY_LIMIT:
        "50"
    };

    let code;

    let calls = 0;

    /* ======================================
       SIMULATED EXTERNAL DEPENDENCIES
       ====================================== */

    const mocks = {
      "server-only": {},

      domainQuote: {},

      domainsRegistrar: {},

      store: {},

      app: {},

      auth: {},

      "previewAccess.mjs": {},

      websiteCheckoutReadiness: {},

      projectFinance: {
        safeId: () => true
      },

      productionAccess: {
        checkAccount: async () => {},

        AccessDenied:
          class extends Error {}
      },

      firestore: {
        FieldValue: {
          serverTimestamp: () => 1
        }
      }
    };

    /* ======================================
       SIMULATED EMAIL AND PAYSTACK PROVIDERS
       ====================================== */

    async function send(url, options) {
      const body = JSON.parse(
        options.body
      );

      if (
        url === "https://api.resend.com/emails"
      ) {
        code = body.text.match(/\d{6}/)[0];

        return Response.json({
          id: "sent"
        });
      }

      assert.equal(
        url,
        "https://api.paystack.co/transaction/initialize"
      );

      assert.equal(
        body.amount,
        49900
      );

      calls++;

      return Response.json({
        status: true,

        data: {
          reference: body.reference,

          authorization_url:
            "https://checkout.paystack.com/example"
        }
      });
    }

    /* ======================================
       LOAD ACTUAL TYPESCRIPT SERVICES
       ====================================== */

    function load(path) {
      const out = {};

      const js = ts.transpileModule(
        fs.readFileSync(
          "src/" + path + ".ts",
          "utf8"
        ),

        {
          compilerOptions: {
            module:
              ts.ModuleKind.CommonJS,

            target:
              ts.ScriptTarget.ES2022
          }
        }
      ).outputText;

      new Function(
        "exports",
        "require",
        "fetch",
        "process",
        js
      )(
        out,

        k =>
          mocks[k.split("/").pop()] ??
          req(k),

        send,

        {
          env
        }
      );

      return out;
    }

    for (
      const name of [
        "uploadShield",
        "identity",
        "verificationDelivery",
        "purchaseVerification",
        "verificationChallenge",
        "websitePaymentGate",
        "websitePayment"
      ]
    ) {
      mocks[name] = load(
        "lib/" + name
      );
    }

    mocks.identity.identity =
      async () => ({
        uid,
        email,
        db,
        role: "customer"
      });

    const {
      POST
    } = load(
      "app/api/portal/website-payment/route"
    );

    /* ======================================
       SIMULATED CUSTOMER REQUEST
       ====================================== */

    const run = async (
      action,
      status,
      value,
      price = 49900
    ) => {
      const res = await POST(
        new Request(
          "https://test.org/api/portal/website-payment",

          {
            method: "POST",

            headers: {
              "Content-Type":
                "application/json",

              cookie:
                "__Host-stockai-portal=" +
                "f".repeat(64)
            },

            body: JSON.stringify({
              id,
              action,
              confirm: true,
              version: 1,
              price,
              code: value
            })
          }
        )
      );

      const data = await res.json();

      assert.equal(
        res.status,
        status,
        JSON.stringify(data)
      );

      return data;
    };

    /* ======================================
       REJECT MISSING VERIFICATION CODE
       ====================================== */

    await run(
      "start",
      422
    );

    /* Reject modified quotation amounts. */

    await run(
      "send",
      409,
      undefined,
      1
    );

    /* Issue a valid purchase code. */

    assert.equal(
      (
        await run(
          "send",
          200
        )
      ).sent,

      true
    );

    /* Reject incorrect codes. */

    await run(
      "start",
      422,

      code === "000000"
        ? "111111"
        : "000000"
    );

    /* Confirm failed attempts are retained. */

    assert.equal(
      [...rows].find(
        ([k]) =>
          k.startsWith("corePurchaseCodes/")
      )[1].attempts,

      1
    );

    /* No provider calls or payment reservations. */

    assert.equal(calls, 0);

    assert(
      !rows.has(
        "coreWebsitePayments/" + id
      )
    );

    /* ======================================
       SUCCESSFUL VERIFIED CHECKOUT
       ====================================== */

    assert.equal(
      (
        await run(
          "start",
          200,
          code
        )
      ).url,

      "https://checkout.paystack.com/example"
    );

    /* Prevent successful code replay. */

    await run(
      "start",
      422,
      code
    );

    /* Simulate passing the resend cooldown. */

    for (const [k, row] of rows) {
      if (
        k.startsWith("coreVerificationLimits/")
      ) {
        row.last -= 61000;
      }
    }

    /* Issue a fresh verification code. */

    await run(
      "send",
      200
    );

    /* Reuse the existing pending checkout. */

    assert.equal(
      (
        await run(
          "start",
          200,
          code
        )
      ).url,

      "https://checkout.paystack.com/example"
    );

    /* Only one Paystack transaction permitted. */

    assert.equal(calls, 1);
  }
);
