import test from "node:test";

import assert from "node:assert/strict";

import {
  readFileSync
} from "node:fs";

import {
  createRequire
} from "node:module";

import ts from "typescript";

import {
  canServe,
  billingAllows
} from "./renewalAccess.mjs";

/* ==========================================
   STOCKAI-PRO RENEWAL DELIVERY TESTS
   ========================================== */

const req = createRequire(
  import.meta.url
);

const id =
  "a".repeat(64);

const owner =
  "customer";

const project =
  "site";

const job =
  "job";

const digest =
  "b".repeat(64);

const binding = {
  target: {
    reviewId:
      id,

    owner,

    job,

    project
  },

  paymentDigest:
    digest
};

const cfg = {
  websiteRenewals:
    true,

  websiteRenewalMail:
    true,

  websiteRenewalEnforcement:
    true
};

const start = Date.parse(
  "2028-02-01T00:00:00+02:00"
);

const day = 86400000;

const invoice =
  id + "-2028-02";

const key =
  invoice + "-due";

const plan = {
  owner,

  project,

  job,

  digest,

  reviewId:
    id,

  monthly:
    5000,

  start,

  invoice,

  state:
    "due",

  suspended:
    false
};

const bill = {
  ...plan,

  amountCents:
    5000,

  mode:
    "live",

  currency:
    "ZAR",

  dueBefore:
    start,

  end:
    start + 29 * day,

  status:
    "open"
};

const notice = {
  owner,

  reviewId:
    id,

  status:
    "queued",

  reason:
    "due"
};

/* ==========================================
   PUBLIC WEBSITE ACCESS TESTS
   ========================================== */

test(
  "Suspension and restoration respect site identity and switches",

  async () => {
    const blocked = {
      ...plan,

      suspended:
        true
    };

    assert.equal(
      canServe(
        cfg,
        blocked,
        binding
      ),

      false
    );

    assert.equal(
      canServe(
        cfg,
        plan,
        binding
      ),

      true
    );

    /* Reject mismatched website ownership. */

    assert.equal(
      canServe(
        cfg,

        {
          ...plan,

          owner:
            "other"
        },

        binding
      ),

      false
    );

    /* Initial publication before enrolment. */

    assert.equal(
      canServe(
        cfg,

        undefined,

        binding
      ),

      true
    );

    /* Verify global enforcement switch. */

    assert.equal(
      canServe(
        {
          ...cfg,

          websiteRenewalEnforcement:
            false
        },

        blocked,

        binding
      ),

      true
    );

    /* Simulated Firestore billing records. */

    const db = {
      doc:
        x => x,

      getAll:
        async (...paths) => {
          assert.deepEqual(
            paths,

            [
              "settings/coreEngines",

              "coreWebsiteRenewals/" + id
            ]
          );

          return [
            {
              data:
                () => cfg
            },

            {
              data:
                () => blocked
            }
          ];
        }
    };

    assert.equal(
      await billingAllows(
        db,
        binding
      ),

      false
    );

    /* Simulate successful payment restoration. */

    blocked.suspended = false;

    assert.equal(
      await billingAllows(
        db,
        binding
      ),

      true
    );
  }
);

/* ==========================================
   SIMULATED EMAIL DELIVERY ENVIRONMENT
   ========================================== */

function setup() {
  let now =
    start - day;

  let fail =
    false;

  const row = {
    ...notice
  };

  const calls = [];

  const rows = new Map([
    [
      "settings/coreEngines",

      cfg
    ],

    [
      "coreWebsiteRenewals/" + id,

      {
        ...plan
      }
    ],

    [
      "coreWebsiteRenewalInvoices/" +
        invoice,

      {
        ...bill
      }
    ],

    [
      "coreWebsiteRenewalNotices/" +
        key,

      row
    ]
  ]);

  const snap = k => ({
    data:
      () => rows.get(k),

    get:
      f => rows.get(k)?.[f]
  });

  const tx = {
    get:
      snap,

    getAll:
      (...keys) =>
        keys.map(snap),

    update:
      (k, v) =>
        Object.assign(
          rows.get(k),
          v
        )
  };

  const db = {
    doc:
      x => x,

    collection:
      k => ({
        doc:
          x => k + "/" + x
      }),

    runTransaction:
      fn => fn(tx)
  };

  /* ========================================
     SIMULATED FIREBASE AUTHENTICATION
     ======================================== */

  const mocks = {
    "server-only": {},

    "firebase-admin/app": {
      getApp:
        () => ({})
    },

    "firebase-admin/auth": {
      getAuth:
        () => ({
          getUser:
            async () => ({
              uid:
                owner,

              emailVerified:
                true,

              email:
                "buyer@example.org"
            })
        })
    },

    "./websiteRenewals": {
      validReview:
        x => x === id,

      source:
        async () => plan
    }
  };

  /* ========================================
     LOAD ACTUAL TYPESCRIPT SERVICES
     ======================================== */

  function load(name) {
    const out = {};

    const js = ts.transpileModule(
      readFileSync(
        "src/lib/" + name + ".ts",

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
      "Date",
      "fetch",
      "process",
      js
    )(
      out,

      k => mocks[k] ?? req(k),

      class extends Date {
        static now() {
          return now;
        }
      },

      async (_, options) => {
        calls.push([
          options.headers[
            "Idempotency-Key"
          ],

          options.body
        ]);

        if (fail) {
          throw Error(
            "Timeout"
          );
        }

        return Response.json({
          id:
            "receipt"
        });
      },

      {
        env: {
          RESEND_API_KEY:
            "fake",

          RESEND_FROM:
            "fake",

          STOCKAI_PAYMENT_ORIGIN:
            "https://example.org"
        }
      }
    );

    return out;
  }

  mocks["./renewalCalendar"] =
    load("renewalCalendar");

  const {
    message,
    processNotice
  } = load("renewalMail");

  return {
    row,

    calls,

    message,

    run:
      () =>
        processNotice(
          db,
          key
        ),

    retry:
      () => {
        now += 121000;

        fail = false;
      },

    fail:
      () => {
        fail = true;
      }
  };
}

/* ==========================================
   STALE PAYMENT REMINDER PREVENTION
   ========================================== */

test(
  "Paid or stale bills cannot trigger a due reminder",

  () => {
    const {
      message
    } = setup();

    /* Paid invoice. */

    assert.equal(
      message(
        key,

        notice,

        plan,

        {
          ...bill,

          status:
            "paid"
        },

        start - day
      ),

      null
    );

    /* Outdated payment reminder. */

    assert.equal(
      message(
        key,
        notice,
        plan,
        bill,
        start
      ),

      null
    );

    /* Incorrect invoice amount. */

    assert.equal(
      message(
        key,

        notice,

        plan,

        {
          ...bill,

          amountCents:
            1
        },

        start - day
      ),

      null
    );

    /* Correct monthly payment. */

    assert.match(
      message(
        key,
        notice,
        plan,
        bill,
        start - day
      ).text,

      /R50\.00/
    );

    /* Overdue notification. */

    assert.match(
      message(
        invoice + "-overdue",

        {
          ...notice,

          reason:
            "overdue"
        },

        {
          ...plan,

          state:
            "overdue"
        },

        bill,

        start
      ).title,

      /overdue/
    );
  }
);

/* ==========================================
   DOMAIN NOTIFICATION TESTS
   ========================================== */

test(
  "Domain reminders use confirmed expiry and suppress old thresholds",

  () => {
    const {
      message
    } = setup();

    const expiry =
      start + 20 * day;

    const a = {
      ...plan,

      host:
        "example.org",

      expiry
    };

    const n = {
      ...notice,

      reason:
        "30-days"
    };

    const k =
      id +
      "-domain-" +
      expiry +
      "-30-days";

    assert.match(
      message(
        k,
        n,
        a,
        bill,
        start
      ).title,

      /30 days/
    );

    /* Suppress outdated thirty-day reminders. */

    assert.equal(
      message(
        k,
        n,
        a,
        bill,
        expiry - day
      ),

      null
    );

    /* Prevent unverified expiry statements. */

    assert.equal(
      message(
        k,

        n,

        {
          ...a,

          expiry:
            null
        },

        bill,

        start
      ),

      null
    );
  }
);

/* ==========================================
   INTERRUPTED EMAIL DELIVERY RECOVERY
   ========================================== */

test(
  "Interrupted delivery reuses its request and skips completed notices",

  async () => {
    const s = setup();

    /* Simulate an interrupted provider request. */

    s.fail();

    await assert.rejects(
      s.run()
    );

    /* Immediate retries must wait. */

    assert.equal(
      await s.run(),

      "skipped"
    );

    /* Simulate the retry interval passing. */

    s.retry();

    assert.equal(
      await s.run(),

      "sent"
    );

    /* Completed notifications stay completed. */

    assert.equal(
      await s.run(),

      "skipped"
    );

    assert.equal(
      s.calls.length,

      2
    );

    /* Identical delivery identifiers and body. */

    assert.deepEqual(
      s.calls[0],

      s.calls[1]
    );

    assert.equal(
      s.row.providerId,

      "receipt"
    );
  }
);
