import {
  test
} from "node:test";

import assert from "node:assert/strict";

import {
  readFileSync
} from "node:fs";

import ts from "typescript";

import * as domain from "../src/lib/domainQuote.ts";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   COMMERCIAL JOURNEY REGRESSION TESTS
   ========================================== */

/* ==========================================
   LOAD TYPESCRIPT APPLICATION SERVICES
   ========================================== */

function load(
  name,
  deps
) {
  const path = new URL(
    "../src/lib/" +
    name +
    ".ts",

    import.meta.url
  );

  const js = ts.transpileModule(
    readFileSync(
      path,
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

  const out = {};

  new Function(
    "exports",
    "require",
    js
  )(
    out,
    k => deps[k]
  );

  return out;
}

/* ==========================================
   DOMAIN REGISTRATION TEST DATA
   ========================================== */

const {
  readiness
} = load(
  "registrarReadiness",
  {
    "./domainQuote": domain
  }
);

const job =
  "brief-" + "a".repeat(64);

const config = {
  enabled: true,

  version: "v1",

  rates: [
    {
      suffix: "co.za",

      price: 9000,

      renewal: 9500
    }
  ]
};

const registration = domain.offer(
  config,
  "shopdemo.co.za"
);

const row = {
  job,

  owner: "u",

  registration,

  reference: "ref",

  status: "awaiting_details"
};

const agreement = {
  owner: "u",

  digest: "d",

  paymentStatus: "verified",

  paymentReference: "ref",

  terms: {
    registration,

    engine: "website",

    mode: "live",

    price: 58900
  }
};

const payment = {
  state: "verified",

  uid: "u",

  mode: "live",

  digest: "d",

  reference: "ref",

  amount: 58900
};

/* ==========================================
   DOMAIN REGISTRATION VALIDATION
   ========================================== */

test(
  "Paid domain checks respect owner, payment, claim and registrar version",

  () => {
    const check = (
      p = payment,

      c = config,

      online = true,

      claimed = false
    ) =>
      readiness(
        "u",

        job,

        row,

        agreement,

        p,

        c,

        online,

        claimed
      );

    /* VALID DOMAIN REGISTRATION */

    assert.equal(
      check(),
      "awaiting_details"
    );

    /* DISABLED REGISTRAR */

    assert.equal(
      check(
        payment,
        config,
        false
      ),

      "paused"
    );

    /* EXISTING DOMAIN CLAIM */

    assert.equal(
      check(
        payment,
        config,
        true,
        true
      ),

      "review"
    );

    /* REGISTRAR VERSION CHANGED */

    assert.equal(
      check(
        payment,
        {
          ...config,

          version: "v2"
        }
      ),

      "review"
    );

    /* REJECT INVALID PAYMENT RECORDS */

    for (
      const patch of [
        {
          uid: "other"
        },

        {
          amount: 1
        },

        {
          state: "pending"
        },

        {
          mode: "test"
        },

        {
          digest: "x"
        }
      ]
    ) {
      assert.throws(
        () =>
          check({
            ...payment,
            ...patch
          })
      );
    }
  }
);

/* ==========================================
   MULTI-FACTOR AUTHENTICATION VALIDATION
   ========================================== */

test(
  "Only enrolled factors can resolve a challenge",

  async () => {
    const {
      finishFactor
    } = load(
      "verificationSms",

      {
        "firebase/auth": {
          TotpMultiFactorGenerator: {
            assertionForSignIn:
              (uid, code) =>
                [uid, code]
          },

          PhoneAuthProvider: {
            credential:
              (id, code) =>
                [id, code]
          },

          PhoneMultiFactorGenerator: {
            assertion:
              x => x
          }
        }
      }
    );

    const r = {
      hints: [
        {
          factorId: "phone"
        },

        {
          factorId: "totp",

          uid: "device"
        }
      ],

      resolveSignIn:
        async x => x
    };

    /* REJECT MISSING SMS SESSION */

    assert.throws(
      () =>
        finishFactor(
          r,
          0,
          "",
          "012345"
        )
    );

    /* REJECT INVALID CODE LENGTH */

    assert.throws(
      () =>
        finishFactor(
          r,
          1,
          "",
          "1234"
        )
    );

    /* REJECT UNKNOWN FACTOR */

    assert.throws(
      () =>
        finishFactor(
          r,
          2,
          "id",
          "012345"
        )
    );

    /* ACCEPT AUTHENTICATOR ASSERTION */

    assert.deepEqual(
      await finishFactor(
        r,
        1,
        "",
        "012345"
      ),

      [
        "device",
        "012345"
      ]
    );

    /* ACCEPT SMS ASSERTION */

    assert.deepEqual(
      await finishFactor(
        r,
        0,
        "id",
        "012345"
      ),

      [
        "id",
        "012345"
      ]
    );
  }
);
