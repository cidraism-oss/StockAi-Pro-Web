import test from "node:test";

import assert from "node:assert/strict";

import {
  readFileSync
} from "node:fs";

import ts from "typescript";

/* ==========================================
   STOCKAI-PRO REPORT DASHBOARD TESTS
   ========================================== */

function load(
  path,
  mocks = {}
) {
  const out = {};

  const src = readFileSync(
    "src/" + path + ".ts",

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

    k => mocks[k],

    {
      env: {
        STOCKAI_OWNER_UID:
          "owner"
      }
    }
  );

  return out;
}

/* ==========================================
   LOAD REPORT PRESENTATION SERVICE
   ========================================== */

const {
  checks,
  csv
} = load(
  "lib/reportView"
);

const end = Date.parse(
  "2027-01-01T00:00:00+02:00"
);

const report = {
  id:
    "daily-2026-12-31",

  kind:
    "daily",

  end,

  start:
    end - 86400000,

  label:
    "2026-12-31",

  at:
    end + 60000,

  sales: {
    count:
      2,

    cents:
      99800
  }
};

/* ==========================================
   SAVED REPORT SCHEDULE TEST
   ========================================== */

test(
  "Reporting controls show saved schedule and due status",

  () => {
    const cfg = {
      next: {
        daily: end
      }
    };

    assert.equal(
      checks(
        cfg,
        end
      )[0].label,

      "Next 2027-01-01 00:01 SAST"
    );

    assert.match(
      checks(
        cfg,

        end + 60000
      )[0].label,

      /Due since/
    );

    assert.equal(
      checks(
        cfg,
        end
      ).filter(
        x => x.enabled
      ).length,

      1
    );
  }
);

/* ==========================================
   DOWNLOADABLE CSV REPORT TEST
   ========================================== */

test(
  "CSV preserves unavailable, zero, cents and safe text",

  () => {
    const entry = {
      report,

      state:
        '=BAD("x")'
    };

    const file = csv(
      entry,

      {
        reviews:
          0,

        orders:
          2,

        deployments:
          null,

        at:
          end
      }
    );

    /* Excel-compatible UTF-8 marker. */

    assert.ok(
      file.startsWith(
        "\uFEFF"
      )
    );

    /* Verify conversion from cents. */

    assert.ok(
      file.includes(
        '"998.00"'
      )
    );

    /* Preserve legitimate zero values. */

    assert.ok(
      file.includes(
        '"Live website review decisions","0"'
      )
    );

    /* Keep unavailable information distinct. */

    assert.ok(
      file.includes(
        '"Live deployment requests created","Unavailable"'
      )
    );

    /* Prevent spreadsheet formula execution. */

    assert.ok(
      file.includes(
        "'=BAD("
      )
    );

    /* Escape embedded quotation marks. */

    assert.ok(
      file.includes(
        '""x""'
      )
    );

    /* Exclude activity that was not requested. */

    assert.ok(
      !csv(entry).includes(
        "Live deployment"
      )
    );
  }
);

/* ==========================================
   REPORT ARCHIVE SECURITY AND DATE TESTS
   ========================================== */

test(
  "Owner-only archive uses the saved period and correct date types",

  async () => {
    let uid =
      "other";

    const filters = [];

    /* Simulated Firestore queries. */

    const db = {
      collection:
        name => ({
          doc:
            () => ({
              get:
                async () => ({
                  get:
                    () => report
                })
            }),

          where(...args) {
            filters.push([
              name,
              ...args
            ]);

            return this;
          },

          count() {
            return {
              get:
                async () => ({
                  data:
                    () => ({
                      count: 3
                    })
                })
            };
          }
        })
    };

    /* Load actual archive route. */

    const {
      GET
    } = load(
      "app/api/admin/executive-reports/archive/route",

      {
        "@/lib/identity": {
          identity:
            async () => ({
              role:
                "admin",

              uid,

              db
            })
        },

        "@/lib/executiveReports": {
          kinds:
            [
              "daily"
            ],

          period:
            () => report
        }
      }
    );

    const run = id =>
      GET(
        new Request(
          "https://test.org/archive?id=" + id
        )
      );

    /* Reject administrators who are not owners. */

    assert.equal(
      (
        await run(report.id)
      ).status,

      403
    );

    assert.equal(
      filters.length,

      0
    );

    /* Switch to the authorised platform owner. */

    uid = "owner";

    /* Reject malformed identifiers. */

    assert.equal(
      (
        await run("invalid")
      ).status,

      400
    );

    /* Reject mismatched reporting periods. */

    assert.equal(
      (
        await run("daily-2026-12-30")
      ).status,

      409
    );

    /* Confirm operational statistics. */

    assert.equal(
      (
        await (
          await run(report.id)
        ).json()
      ).reviews,

      3
    );

    /* Verify all reporting date boundaries. */

    const dates = filters.filter(
      x => x[1] === "createdAt"
    );

    assert.equal(
      dates.length,

      6
    );

    for (
      const [
        name,
        ,
        op,
        value
      ] of dates
    ) {
      assert.equal(
        value instanceof Date,

        name === "appBuilderPurchases"
      );

      assert.equal(
        +value,

        op === ">="
          ? report.start
          : report.end
      );
    }
  }
);
