import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

import * as domain from "../src/lib/domainQuote.ts";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   DOMAIN REGISTRATION REGRESSION TESTS
   ========================================== */

/* ==========================================
   LOAD APPLICATION SERVICES
   ========================================== */

function load(name, mocks, fetch) {
  const exports = {};

  const code = ts.transpileModule(
    readFileSync(
      new URL(
        "../src/lib/" + name + ".ts",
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

  runInNewContext(code, {
    exports,

    require: (k) => mocks[k],

    fetch,

    URLSearchParams,

    AbortSignal,

    process: {
      env: {
        DOMAINS_USERNAME: "test",

        DOMAINS_PASSWORD: "mock",
      },
    },
  });

  return exports;
}

/* ==========================================
   SIMULATED DOMAIN PROVIDER SETTINGS
   ========================================== */

const config = domain.settings(
  {
    enabled: true,

    ns1: "ns1.test.net",

    ns2: "ns2.test.net",

    rates: [
      {
        suffix: "co.za",

        cost: 8500,

        price: 12500,

        renewal: 13500,
      },
    ],
  },
  "v1",
);

/* CREATE REGISTRATION QUOTE */

const registration = domain.offer(
  config,
  "MYSHOP.co.za",
);

/* ==========================================
   TEST 1
   DOMAIN PRICE AND WHOLESALE COST PROTECTION
   ========================================== */

test(
  "one year quote excludes private wholesale cost and rejects modified prices",
  () => {
    /* NORMALISE DOMAIN NAME */

    assert.equal(
      registration.host,
      "myshop.co.za",
    );

    /* WHOLESALE COST MUST REMAIN PRIVATE */

    assert.equal(
      registration.cost,
      undefined,
    );

    /* INTERNAL COST REMAINS AVAILABLE */

    assert.equal(
      domain.current(
        config,
        registration,
      ).cost,
      8500,
    );

    /* REJECT MODIFIED CUSTOMER PRICE */

    assert.throws(() =>
      domain.current(
        config,
        {
          ...registration,

          price: 1,
        },
      ),
    );

    /* REJECT OUTDATED PRICE CONFIGURATION */

    assert.throws(() =>
      domain.current(
        {
          ...config,

          version: "v2",
        },
        registration,
      ),
    );
  },
);

/* ==========================================
   TEST 2
   DOMAIN VALIDATION AND ACTIVATION
   ========================================== */

test(
  "paused, malformed, unsupported or nested names cannot be quoted",
  () => {
    /* DISABLED REGISTRAR INTEGRATION */

    assert.throws(() =>
      domain.offer(
        domain.off,
        registration.host,
      ),
    );

    /* INVALID DOMAIN REQUESTS */

    for (const name of [
      "a.b.co.za",

      "-abc.co.za",

      "abc.com",

      "http://shop.co.za",

      "shop.co.za/path",

      "a b.co.za",
    ]) {
      assert.throws(() =>
        domain.offer(
          config,
          name,
        ),
      );
    }

    /* DUPLICATE NAMESERVER PROTECTION */

    assert.throws(() =>
      domain.settings(
        {
          ...config,

          ns2: config.ns1,
        },
        "v2",
      ),
    );
  },
);

/* ==========================================
   TEST 3
   DOMAIN REGISTRATION QUOTATION
   ========================================== */

test(
  "fee is charged once, independent of monthly fees and extra work percentages",
  () => {
    const { priceBrief } = load(
      "briefPricing",
      {
        "./domainQuote": domain,

        "./quotes": {
          cents: (n) =>
            Number.isSafeInteger(n) &&
            n >= 0,

          total: (a) =>
            a.reduce(
              (x, y) => x + y,
              0,
            ),
        },
      },
    );

    const r = {
      verified: true,

      price: 0,

      cost: 0,

      runningCost: 0,

      monthly: 0,
    };

    /* GENERATE WEBSITE QUOTATION */

    const price = (reg) =>
      priceBrief(
        "u",

        1,

        "fp",

        {
          engine: "website",

          items: ["ai", "voice"].map(
            (id) => ({
              id,

              title: id,
            }),
          ),

          checks: [],
        },

        {
          verified: true,

          fingerprint: "fp",

          pages: 2,

          domain: "existing",

          registration: reg,

          extras: [],

          rationale: "Standard",
        },

        {
          website: r,

          ai: r,

          voice: r,

          _adjustment: 20,
        },
      );

    /* QUOTE WITHOUT REGISTRATION */

    const base = price();

    /* QUOTE WITH REGISTRATION */

    const quote = price({
      ...registration,

      cost: 8500,
    });

    /* VERIFY CUSTOMER REGISTRATION CHARGE */

    assert.equal(
      quote.price - base.price,
      12500,
    );

    /* VERIFY INTERNAL WHOLESALE COST */

    assert.equal(
      quote.cost - base.cost,
      8500,
    );

    /* VERIFY MONTHLY FEES REMAIN UNCHANGED */

    assert.equal(
      quote.monthly,
      base.monthly,
    );

    /* ENSURE DOMAIN IS CHARGED ONLY ONCE */

    assert.equal(
      quote.rows.filter(
        (r) =>
          r.id === "domainRegistration",
      ).length,
      1,
    );
  },
);

/* ==========================================
   SIMULATED DOMAIN REGISTRANT
   ========================================== */

const person = {
  name: "Test Person",

  email: "person@example.org",

  phone: "+27.821234567",

  province: "Gauteng",

  address: "1 Example Street",

  postal: "1234",

  city: "Example",

  country: "ZA",
};

/* ==========================================
   TEST 4
   DOMAIN REGISTRAR API RESPONSES
   ========================================== */

test(
  "registrar handles string booleans, premium results and pending requests",
  async () => {
    let answer = {
      sld: "myshop",

      tld: "co.za",

      intReturnCode: 1,

      isAvailable: "true",

      isPremium: "false",
    };

    const calls = [];

    /* SIMULATED REGISTRAR SERVICE */

    const api = load(
      "domainsRegistrar",

      {
        "./domainQuote": domain,
      },

      async (url, options) => {
        calls.push({
          url,

          options,
        });

        return {
          ok: true,

          json: async () => answer,
        };
      },
    );

    /* AVAILABLE STANDARD DOMAIN */

    assert.equal(
      await api.available(
        registration.host,
        "mock",
      ),
      true,
    );

    /* PREMIUM DOMAIN MUST BE EXCLUDED */

    answer.isPremium = "true";

    assert.equal(
      await api.available(
        registration.host,
        "mock",
      ),
      false,
    );

    /* UNAVAILABLE DOMAIN */

    answer.isPremium = false;

    answer.isAvailable = "false";

    assert.equal(
      await api.available(
        registration.host,
        "mock",
      ),
      false,
    );

    /* SIMULATE PENDING REGISTRATION */

    answer = {
      strUUID: "receipt",

      strDomainName:
        registration.host,

      intReturnCode: 2,
    };

    assert.equal(
      (
        await api.register(
          registration.host,

          config,

          person,

          "mock",
        )
      ).status,
      "pending",
    );

    /* VERIFY REGISTRATION INFORMATION */

    const req = calls.at(-1);

    assert.equal(
      req.options.body.get("period"),
      "1",
    );

    assert.equal(
      req.options.body.get(
        "registrantEmail",
      ),
      person.email,
    );

    assert.equal(
      req.options.body.get("ns2"),
      config.ns2,
    );

    assert.equal(
      req.options.method,
      "POST",
    );
  },
);

/* ==========================================
   DOMAIN PURCHASE TEST ENVIRONMENT
   ========================================== */

function order({
  fail = false,
  mode = "live",
} = {}) {
  const job =
    "brief-" + "a".repeat(64);

  const row = {
    owner: "u",

    job,

    status: "awaiting_details",

    reference: "ref",

    registration,
  };

  /* VERIFIED AGREEMENT */

  const agreement = {
    owner: "u",

    terms: {
      registration,

      engine: "website",

      mode,

      price: 62400,
    },

    paymentReference: "ref",

    paymentStatus: "verified",

    digest: "d",
  };

  /* VERIFIED PAYMENT */

  const payment = {
    mode,

    uid: "u",

    state: "verified",

    reference: "ref",

    amount: 62400,

    digest: "d",
  };

  const ref = {
    update: (data) =>
      Object.assign(row, data),
  };

  let calls = 0;

  let claimed = false;

  /* ========================================
     SIMULATED FIRESTORE TRANSACTIONS
     ======================================== */

  const db = {
    doc: () => ref,

    collection: () => ({
      doc: () => ref,
    }),

    runTransaction: (fn) =>
      fn({
        getAll: () =>
          [
            row,

            agreement,

            payment,

            {
              config,
            },

            {
              maintenance: false,
            },

            {
              core: true,

              website: true,
            },
          ].map((d) => ({
            exists: true,

            data: () => d,

            get: (k) => d[k],
          })),

        get: () => ({
          exists: claimed,
        }),

        create: () => {
          claimed = true;
        },

        update: (ref, d) =>
          ref.update(d),
      }),
  };

  /* ========================================
     LOAD WEBSITE ONBOARDING SERVICE
     ======================================== */

  const api = load(
    "websiteOnboarding",
    {
      "firebase-admin/firestore": {
        FieldValue: {
          delete: () => null,
        },
      },

      "./productionAccess": {
        checkAccount: () => true,
      },

      "./uploadShield": {
        Blocked: Error,
      },

      "./domainsRegistrar": {
        contact: (p) => p,

        connect: () => "mock",

        available: () => true,

        register: () => {
          calls++;

          /* SIMULATE REGISTRAR FAILURE */

          if (fail) {
            throw Error();
          }

          return {
            status: "registered",
          };
        },
      },
    },
  );

  return {
    send: (
      uid = "u",
      host = registration.host,
    ) =>
      api.submitRegistrant(
        db,

        job,

        uid,

        person,

        host,
      ),

    calls: () => calls,
  };
}

/* ==========================================
   TEST 5
   UNAUTHORISED DOMAIN PURCHASE PREVENTION
   ========================================== */

test(
  "test payments, different owners and substituted hosts cannot register",
  async () => {
    const o = order();

    /* INCORRECT CUSTOMER */

    await assert.rejects(
      o.send("other"),
    );

    /* CUSTOMER CHANGES PURCHASED DOMAIN */

    await assert.rejects(
      o.send(
        "u",
        "other.co.za",
      ),
    );

    /* TEST PAYMENTS CANNOT PURCHASE DOMAINS */

    await assert.rejects(
      order({
        mode: "test",
      }).send(),
    );

    /* NO REGISTRAR PURCHASE ATTEMPT */

    assert.equal(
      o.calls(),
      0,
    );
  },
);

/* ==========================================
   TEST 6
   DUPLICATE REGISTRATION PREVENTION
   ========================================== */

test(
  "duplicate submissions and uncertain registrar outcomes never repeat a purchase",
  async () => {
    for (const fail of [
      true,
      false,
    ]) {
      const o = order({
        fail,
      });

      /* INITIAL REGISTRATION ATTEMPT */

      assert.equal(
        await o.send(),

        fail
          ? "review"
          : "registered",
      );

      /* REJECT DUPLICATE SUBMISSION */

      await assert.rejects(
        o.send(),
      );

      /* ONLY ONE REGISTRAR PURCHASE REQUEST */

      assert.equal(
        o.calls(),
        1,
      );
    }
  },
);
