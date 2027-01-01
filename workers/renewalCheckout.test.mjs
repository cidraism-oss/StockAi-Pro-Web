import test from "node:test";

import assert from "node:assert/strict";

import {
  readFileSync
} from "node:fs";

import {
  createRequire
} from "node:module";

import {
  createHmac
} from "node:crypto";

import ts from "typescript";

const req = createRequire(
  import.meta.url
);

/* ==========================================
   STOCKAI-PRO RENEWAL CHECKOUT TESTS
   ========================================== */

const id =
  "a".repeat(64);

const invoice =
  id + "-2028-02";

const reference =
  "stockai-renew-" + invoice;

const env = {
  CORE_WEBSITE_CHECKOUT:
    "live",

  STOCKAI_PAYMENT_ORIGIN:
    "https://example.org",

  PAYSTACK_SECRET_KEY:
    "sk_live_mock",

  VERIFICATION_SECRET:
    "x".repeat(40),

  VERIFICATION_EMAIL_DAILY_LIMIT:
    "50",

  RESEND_API_KEY:
    "fake",

  RESEND_FROM:
    "fake"
};

const start = Date.parse(
  "2028-02-01T00:00:00+02:00"
);

let now = start;

let code;

let calls = 0;

const price = 5000;

const owner = "buyer";

const email = "buyer@example.org";

const source = {
  owner,

  project:
    "site",

  job:
    "job",

  digest:
    id,

  monthly:
    price
};

/* ==========================================
   SIMULATED EXTERNAL DEPENDENCIES
   ========================================== */

const mocks = {
  "server-only": {},

  identity: {
    cookieToken:
      r => r.headers.get("cookie")
  },

  websiteRenewals: {
    source:
      async () => source
  },

  productionAccess: {
    checkAccount:
      async () => {}
  }
};

/* ==========================================
   SIMULATED EMAIL AND PAYSTACK PROVIDERS
   ========================================== */

async function send(
  url,
  opt
) {
  const body = JSON.parse(
    opt.body
  );

  if (
    url === "https://api.resend.com/emails"
  ) {
    code =
      body.text.match(/\d{6}/)[0];

    return Response.json({
      id: "ok"
    });
  }

  assert.equal(
    url,

    "https://api.paystack.co/transaction/initialize"
  );

  assert.equal(
    body.reference,

    reference
  );

  assert.equal(
    body.amount,

    price
  );

  calls++;

  return Response.json({
    status:
      true,

    data: {
      reference,

      authorization_url:
        "https://checkout.paystack.com/test"
    }
  });
}

/* ==========================================
   LOAD ACTUAL TYPESCRIPT SERVICES
   ========================================== */

function load(file) {
  const js = ts.transpileModule(
    readFileSync(
      "src/" + file + ".ts",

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
    "process",
    "Date",
    "fetch",
    js
  )(
    out,

    k =>
      mocks[k.split("/").pop()] ??
      req(k),

    {
      env
    },

    class extends Date {
      static now() {
        return now;
      }
    },

    send
  );

  return out;
}

for (
  const name of [
    "uploadShield",
    "verificationDelivery",
    "purchaseVerification",
    "renewalCalendar"
  ]
) {
  mocks[name] = load(
    "lib/" + name
  );
}

/* ==========================================
   CUSTOMER RENEWAL CHECKOUT TEST
   ========================================== */

test(
  "Suspended customer can pay once, with fresh verification for a pending link",

  async () => {
    const {
      renewalCheckout
    } = load(
      "lib/renewalCheckout"
    );

    const plan = {
      ...source,

      invoice,

      start,

      suspended:
        true
    };

    const bill = {
      ...source,

      start,

      end:
        mocks.renewalCalendar
          .cycle(start).end,

      dueBefore:
        start,

      status:
        "open",

      reviewId:
        id,

      mode:
        "live",

      currency:
        "ZAR",

      amountCents:
        price
    };

    const rows = new Map([
      [
        "settings/coreEngines",

        {
          websiteRenewals:
            true
        }
      ],

      [
        "coreWebsiteRenewals/" + id,

        plan
      ],

      [
        "coreWebsiteRenewalInvoices/" +
          invoice,

        bill
      ]
    ]);

    /* Simulated Firestore transactions. */

    const get = k => ({
      exists:
        rows.has(k),

      data:
        () => rows.get(k),

      get:
        x => rows.get(k)?.[x]
    });

    const tx = {
      get,

      getAll:
        (...a) => a.map(get),

      set:
        (k, v) => rows.set(k, v),

      update:
        (k, v) =>
          Object.assign(
            rows.get(k),
            v
          ),

      delete:
        k => rows.delete(k)
    };

    const db = {
      doc:
        k => k,

      collection:
        k => ({
          doc:
            id => k + "/" + id
        }),

      runTransaction:
        fn => fn(tx)
    };

    const run = (
      action,

      pin,

      amount = price,

      cookie = "session",

      uid = owner
    ) =>
      renewalCheckout(
        db,

        new Request(
          "https://example.org",

          {
            headers: {
              cookie
            }
          }
        ),

        uid,

        email,

        invoice,

        amount,

        action,

        pin
      );

    /* Reject altered payment amounts. */

    await assert.rejects(
      run(
        "send",
        null,
        1
      ),

      e => e.status === 409
    );

    /* Reject a different customer. */

    await assert.rejects(
      run(
        "send",
        null,
        price,
        "session",
        "other"
      ),

      e => e.status === 403
    );

    /* Issue a valid code. */

    await run("send");

    /* Reject a different browser session. */

    await assert.rejects(
      run(
        "start",
        code,
        price,
        "other"
      ),

      e => e.status === 422
    );

    /* Reject incorrect verification. */

    await assert.rejects(
      run(
        "start",

        code === "000000"
          ? "111111"
          : "000000"
      ),

      e => e.status === 422
    );

    assert.equal(
      calls,
      0
    );

    /* Successful verified payment initiation. */

    const first = await run(
      "start",
      code
    );

    assert.equal(
      first.url,

      "https://checkout.paystack.com/test"
    );

    /* Reject successful code reuse. */

    await assert.rejects(
      run(
        "start",
        code
      ),

      e => e.status === 422
    );

    /* Request another verification code. */

    now += 61000;

    await run("send");

    /* Resume the existing payment link. */

    assert.deepEqual(
      await run(
        "start",
        code
      ),

      first
    );

    /* Only one Paystack transaction created. */

    assert.equal(
      calls,
      1
    );

    /* A manually paused plan cannot charge. */

    plan.paused = true;

    await assert.rejects(
      run("send"),

      e => e.status === 409
    );
  }
);

/* ==========================================
   PAYSTACK WEBHOOK AUTHENTICATION TEST
   ========================================== */

test(
  "Only authenticated live renewal events reach settlement",

  async () => {
    const seen = [];

    mocks.store = {
      database:
        () => ({})
    };

    mocks.websitePayment = {};

    mocks.renewalSettlement = {
      settleRenewal:
        async (_, ref) =>
          seen.push(ref)
    };

    const {
      POST
    } = load(
      "app/api/webhooks/paystack/route"
    );

    async function post(
      domain,

      signed = true
    ) {
      const body = JSON.stringify({
        event:
          "charge.success",

        data: {
          reference,

          domain,

          status:
            "success",

          currency:
            "ZAR"
        }
      });

      const sig = createHmac(
        "sha512",

        env.PAYSTACK_SECRET_KEY
      )
        .update(body)
        .digest("hex");

      const res = await POST(
        new Request(
          "https://example.org",

          {
            method:
              "POST",

            body,

            headers: {
              "content-type":
                "application/json",

              "x-paystack-signature":
                signed
                  ? sig
                  : "bad"
            }
          }
        )
      );

      return res.status;
    }

    /* Reject invalid signatures. */

    assert.equal(
      await post(
        "live",
        false
      ),

      401
    );

    /* Reject test transactions in live mode. */

    assert.equal(
      await post("test"),

      400
    );

    /* Accept a valid signed live event. */

    assert.equal(
      await post("live"),

      200
    );

    /* Only the correct transaction may settle. */

    assert.deepEqual(
      seen,

      [
        reference
      ]
    );
  }
);
