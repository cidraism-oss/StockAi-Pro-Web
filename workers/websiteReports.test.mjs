import test from "node:test";

import assert from "node:assert/strict";

import {
  readFileSync
} from "node:fs";

import {
  createRequire
} from "node:module";

import ts from "typescript";

const req = createRequire(
  import.meta.url
);

/* ==========================================
   LOAD ACTUAL TYPESCRIPT IMPLEMENTATIONS
   ========================================== */

function load(
  file,
  mocks = {},
  env = {}
) {
  const out = {};

  const src = readFileSync(
    "src/" + file + ".ts",
    "utf8"
  );

  const js = ts.transpileModule(
    src,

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
    "process",
    js
  )(
    out,

    k =>
      k === "server-only"
        ? {}
        : mocks[k] ?? req(k),

    {
      env
    }
  );

  return out;
}

const reports = load(
  "lib/executiveReports"
);

const {
  period,
  due,
  credits
} = reports;

const midnight = Date.parse(
  "2024-01-01T00:00:00+02:00"
);

/* ==========================================
   SOUTH AFRICAN REPORTING PERIOD TESTS
   ========================================== */

test(
  "SAST cutoff and missed periods",

  () => {
    for (const k of reports.kinds) {
      /* One second before scheduled delivery. */

      assert.equal(
        due(
          {
            [k]: midnight
          },

          midnight + 59999
        ),

        undefined
      );

      /* One minute after midnight. */

      const p = due(
        {
          [k]: midnight
        },

        midnight + 60000
      );

      assert.equal(
        p.end,
        midnight
      );

      /* Reporting periods must be continuous. */

      assert.equal(
        period(
          k,
          p.next
        ).start,

        midnight
      );
    }

    /* Monday to Sunday weekly reporting. */

    assert.equal(
      period(
        "weekly",
        midnight
      ).label,

      "2023-12-25 to 2023-12-31"
    );

    /* Leap-year February. */

    assert.equal(
      period(
        "monthly",

        Date.parse(
          "2024-03-01T00:00:00+02:00"
        )
      ).label,

      "2024-02-01 to 2024-02-29"
    );

    /* Oldest outstanding period first. */

    assert.equal(
      due(
        {
          weekly:
            midnight,

          daily:
            midnight + 86400000
        },

        midnight + 2 * 86400000
      ).kind,

      "weekly"
    );
  }
);

/* ==========================================
   AI CREDIT ACCOUNTING TESTS
   ========================================== */

test(
  "Wallet totals exclude tests and unrelated entries",

  () => {
    const path =
      "coreCreditAccounts/u/wallets/live/entries/settle-" +
      "a".repeat(64);

    const row = {
      path,

      charge: 110,

      value: 100
    };

    assert.deepEqual(
      credits([
        row,

        {
          ...row,

          path:
            path.replace(
              "live",
              "test"
            )
        },

        {
          ...row,

          path:
            "other"
        }
      ]),

      {
        billed: 110,

        provider: 100
      }
    );

    /* Negative costs must be rejected. */

    assert.throws(
      () =>
        credits([
          {
            ...row,

            value: -1
          }
        ])
    );
  }
);

/* ==========================================
   REPORT ACCURACY TESTS
   ========================================== */

test(
  "Missing usage is distinct from zero",

  () => {
    const {
      render
    } = load(
      "lib/executiveReportEmail"
    );

    const r = {
      kind:
        "daily",

      label:
        "example",

      at:
        midnight,

      sales: {
        count: 0,

        cents: 0
      }
    };

    const {
      text
    } = render(r);

    assert.match(
      text,
      /R0\.00/
    );

    assert.match(
      text,
      /credits consumed · Unavailable/
    );
  }
);

/* ==========================================
   REPORT PROCESSING AND RECOVERY TESTS
   ========================================== */

test(
  "Cron rejects strangers, retries the saved report and skips sent periods",

  async () => {
    const cfg = {
      owner:
        "owner",

      email:
        true,

      next: {
        daily:
          midnight
      }
    };

    const row = {};

    /* Simulated Firestore document. */

    const wrap = obj => ({
      exists: true,

      get: k =>
        k.split(".").reduce(
          (a, b) => a?.[b],
          obj
        )
    });

    /* Simulated Firestore transaction. */

    const tx = {
      get:
        wrap,

      getAll:
        (...refs) =>
          refs.map(wrap),

      set:
        Object.assign,

      update:
        (obj, fields) => {
          for (
            const [key, v] of
              Object.entries(fields)
          ) {
            const [
              k,
              f
            ] = key.split(".");

            if (f) {
              (obj[k] ??= {})[f] = v;
            } else {
              obj[k] = v;
            }
          }
        }
    };

    const db = {
      doc:
        () => cfg,

      collection:
        () => ({
          doc:
            () => row
        }),

      runTransaction:
        fn => fn(tx)
    };

    let reads = 0;

    let sends = 0;

    /* ======================================
       SIMULATED REPORTING SERVICES
       ====================================== */

    const {
      GET
    } = load(
      "app/api/cron/executive-reports/route",

      {
        "@/lib/store": {
          database:
            () => db
        },

        "@/lib/executiveReports": {
          due,

          collect:
            async (_, p) => {
              reads++;

              return p;
            }
        },

        "@/lib/executiveReportEmail": {
          envelope:
            async () => ({
              hash:
                "same",

              body:
                "report"
            }),

          deliver:
            async id => {
              assert.equal(
                id,
                "daily-2023-12-31"
              );

              /*
                 Simulate the first email
                 delivery attempt failing.
              */

              if (++sends === 1) {
                throw Error();
              }

              return "ok";
            }
        }
      },

      {
        STOCKAI_OWNER_UID:
          "owner",

        CRON_SECRET:
          "key"
      }
    );

    const run = () =>
      GET(
        new Request(
          "https://test.org",

          {
            headers: {
              authorization:
                "Bearer key"
            }
          }
        )
      );

    /* Reject unauthorised requests. */

    assert.equal(
      (
        await GET(
          new Request(
            "https://test.org"
          )
        )
      ).status,

      401
    );

    /* First delivery attempt fails. */

    assert.equal(
      (
        await run()
      ).status,

      503
    );

    /* Prevent immediate duplicate processing. */

    assert.equal(
      (
        await (
          await run()
        ).json()
      ).state,

      "idle"
    );

    /* Simulate lease expiry. */

    row.until =
      cfg.wait.daily = 0;

    /* Recovery reuses the stored report. */

    assert.equal(
      (
        await (
          await run()
        ).json()
      ).state,

      "sent"
    );

    /* Verify advancement to the next period. */

    assert.equal(
      cfg.next.daily,

      midnight + 86400000
    );

    /* Reintroduce an already processed period. */

    cfg.next.daily = midnight;

    await run();

    /* No duplicate aggregation. */

    assert.equal(
      reads,
      1
    );

    /* Only the failed and successful attempts. */

    assert.equal(
      sends,
      2
    );
  }
);
