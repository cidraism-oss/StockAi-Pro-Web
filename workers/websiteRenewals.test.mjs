import test from "node:test";

import assert from "node:assert/strict";

import {
  readFileSync
} from "node:fs";

import ts from "typescript";

/* ==========================================
   STOCKAI-PRO RENEWAL REGRESSION TESTS
   ========================================== */

const start = Date.parse(
  "2028-02-01T00:00:00+02:00"
);

const day = 86400000;

let now =
  start - 8 * day;

let amount = 5000;

const id =
  "a".repeat(64);

const job =
  "brief-" + id;

const project =
  "project-" + id;

const owner =
  "buyer";

const reference =
  "stockai-renew-" +
  id +
  "-2028-02";

const mocks = {
  "server-only": {}
};

/* ==========================================
   LOAD ACTUAL TYPESCRIPT SERVICES
   ========================================== */

function load(name) {
  const js = ts.transpileModule(
    readFileSync(
      "src/lib/" + name + ".ts",

      "utf8"
    ),

    {
      compilerOptions: {
        target:
          ts.ScriptTarget.ES2022,

        module:
          ts.ModuleKind.CommonJS
      }
    }
  ).outputText;

  const out = {};

  new Function(
    "exports",
    "require",
    "Date",
    "process",
    "fetch",
    js
  )(
    out,

    k => mocks[k],

    class extends Date {
      static now() {
        return now;
      }
    },

    {
      env: {
        PAYSTACK_SECRET_KEY:
          "sk_live_mock"
      }
    },

    async () =>
      Response.json({
        status:
          true,

        data: {
          status:
            "success",

          reference,

          amount,

          domain:
            "live",

          currency:
            "ZAR",

          customer: {
            email:
              "buyer@example.org"
          },

          paid_at:
            new Date(now).toISOString()
        }
      })
  );

  mocks["./" + name] = out;

  return out;
}

/* ==========================================
   LOAD RENEWAL IMPLEMENTATIONS
   ========================================== */

const cal = load(
  "renewalCalendar"
);

const {
  syncRenewal
} = load(
  "websiteRenewals"
);

const {
  settleRenewal
} = load(
  "renewalSettlement"
);

/* ==========================================
   CALENDAR AND DOMAIN REMINDER TESTS
   ========================================== */

test(
  "Month-end, seven-day notice, leap year and domain reminders",

  () => {
    const c = cal.firstCycle(
      start - 7 * day
    );

    assert.equal(
      c.start,
      start
    );

    /* February 2028 contains 29 days. */

    assert.equal(
      c.end,

      start + 29 * day
    );

    /* Less than seven days moves the deadline. */

    assert.equal(
      cal.firstCycle(
        start - 7 * day + 1
      ).month,

      "2028-03"
    );

    /* One millisecond before month-end. */

    assert.equal(
      cal.renewalState(
        start,
        start - 1
      ),

      "due"
    );

    /* First instant of the unpaid month. */

    assert.equal(
      cal.renewalState(
        start,
        start
      ),

      "overdue"
    );

    /* Old outstanding invoices require review. */

    assert.equal(
      cal.renewalState(
        start,
        c.end
      ),

      "review"
    );

    /* Missing verified domain expiry. */

    assert.equal(
      cal.domainReminder(
        null,
        start
      ),

      "check-expiry"
    );

    /* Thirty-day reminder. */

    assert.equal(
      cal.domainReminder(
        start + 30 * day,

        start
      ),

      "30-days"
    );

    /* Seven-day reminder. */

    assert.equal(
      cal.domainReminder(
        start + 7 * day,

        start
      ),

      "7-days"
    );

    /* Domain expiry. */

    assert.equal(
      cal.domainReminder(
        start,
        start
      ),

      "expired"
    );
  }
);

/* ==========================================
   SUBSCRIPTION AND PAYMENT TESTS
   ========================================== */

test(
  "Live enrolment, single invoice, suspension, wrong amount and replay",

  async () => {
    const monthly = 5000;

    const digest = id;

    const ref = "original";

    /* ======================================
       SIMULATED WEBSITE PURCHASE RECORDS
       ====================================== */

    const rows = new Map([
      [
        "settings/coreEngines",

        {
          websiteRenewals:
            false
        }
      ],

      [
        "coreWebsiteLive/" + id,

        {
          reviewId:
            id,

          firstLiveAt:
            now
        }
      ],

      [
        "coreWebsiteReviews/" + id,

        {
          state:
            "approved",

          mode:
            "live",

          receipt:
            id,

          job,

          project,

          owner
        }
      ],

      [
        "coreAgreements/" + job,

        {
          owner,

          digest,

          approval: {
            reviewId:
              id,

            receipt:
              id
          },

          paymentStatus:
            "verified",

          paymentReference:
            ref,

          terms: {
            id:
              job,

            mode:
              "live",

            engine:
              "website",

            currency:
              "ZAR",

            price:
              49900,

            monthly
          },

          receipt: {
            monthly,

            project
          }
        }
      ],

      [
        "coreWebsitePayments/" + job,

        {
          id:
            job,

          uid:
            owner,

          project,

          mode:
            "live",

          state:
            "verified",

          digest,

          reference:
            ref,

          amount:
            49900
        }
      ],

      [
        "appBuilderPurchases/" + project,

        {
          ownerUid:
            owner,

          reviewId:
            id,

          quoteId:
            job,

          mode:
            "live",

          productType:
            "website",

          status:
            "paid",

          paymentReference:
            ref,

          monthly,

          digest
        }
      ]
    ]);

    /* ======================================
       SIMULATED FIRESTORE DOCUMENTS
       ====================================== */

    const read = k => ({
      exists:
        rows.has(k),

      get:
        f => rows.get(k)?.[f],

      data:
        () => rows.get(k)
    });

    const tx = {
      get:
        read,

      getAll:
        (...keys) => keys.map(read),

      create:
        (k, v) => {
          assert(
            !rows.has(k)
          );

          rows.set(k, v);
        },

      set:
        (k, v) =>
          rows.set(
            k,

            {
              ...rows.get(k),
              ...v
            }
          ),

      update:
        (k, v) =>
          Object.assign(
            rows.get(k),
            v
          )
    };

    const db = {
      doc:
        k => ({
          k,

          get:
            () => read(k)
        }),

      runTransaction:
        fn =>
          fn({
            get:
              r => read(r.k),

            getAll:
              (...rs) =>
                rs.map(
                  r => read(r.k)
                ),

            create:
              (r, v) =>
                tx.create(
                  r.k,
                  v
                ),

            update:
              (r, v) =>
                tx.update(
                  r.k,
                  v
                ),

            set:
              (r, v) =>
                tx.set(
                  r.k,
                  v
                )
          })
    };

    const sync = () =>
      syncRenewal(
        db,
        id
      );

    /* ======================================
       VERIFY DISABLED GLOBAL SWITCH
       ====================================== */

    assert.equal(
      await sync(),

      "off"
    );

    rows.get(
      "settings/coreEngines"
    ).websiteRenewals = true;

    /* New subscription enrolment. */

    assert.equal(
      await sync(),

      "current"
    );

    /* ======================================
       ADVANCE TO SEVEN-DAY INVOICE PERIOD
       ====================================== */

    now =
      start - 7 * day;

    assert.equal(
      await sync(),

      "due"
    );

    /* Repeated processing must remain safe. */

    await sync();

    /* ======================================
       ADVANCE TO PAYMENT DEADLINE
       ====================================== */

    now = start;

    assert.equal(
      await sync(),

      "overdue"
    );

    const plan = rows.get(
      "coreWebsiteRenewals/" + id
    );

    assert.equal(
      plan.suspended,

      true
    );

    const bill = rows.get(
      "coreWebsiteRenewalInvoices/" +
      plan.invoice
    );

    /* Simulate an authorised checkout. */

    Object.assign(
      bill,

      {
        reference,

        email:
          "buyer@example.org"
      }
    );

    /* ======================================
       REJECT INCORRECT PAYMENT AMOUNT
       ====================================== */

    amount = 1;

    await assert.rejects(
      settleRenewal(
        db,
        reference
      )
    );

    assert.equal(
      bill.status,

      "open"
    );

    /* ======================================
       ACCEPT CORRECT VERIFIED PAYMENT
       ====================================== */

    amount = 5000;

    await settleRenewal(
      db,
      reference
    );

    /* Simulate duplicate Paystack callback. */

    await settleRenewal(
      db,
      reference
    );

    /* Billing suspension removed. */

    assert.equal(
      plan.suspended,

      false
    );

    /* Advance to the following billing month. */

    assert.equal(
      plan.start,

      start + 29 * day
    );

    /* Confirm a single payment history entry. */

    assert.equal(
      [...rows.keys()].filter(
        k => k.startsWith("payments/")
      ).length,

      1
    );
  }
);
