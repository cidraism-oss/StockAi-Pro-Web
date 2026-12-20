import {
  createHash
} from "node:crypto";

import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync
} from "node:fs";

import {
  dirname,
  join
} from "node:path";

import {
  spawnSync
} from "node:child_process";

// Disposable checker container only.
// Never execute generated customer projects
// directly on the StockAI-Pro web server.

const stage = process.argv[2];

if (
  !["build", "test"].includes(stage) ||

  process.cwd() !== "/opt/check" ||

  process.getuid() !== 1000
) {
  throw Error(
    "Incorrect runner"
  );
}

const {
  base,
  digest,
  files
} = JSON.parse(
  readFileSync(0, "utf8")
);

if (
  typeof base !== "string" ||

  !/^source-v1-[a-f0-9]{64}$/.test(
    base
  ) ||

  !Array.isArray(files) ||

  files.length > 512 ||

  createHash("sha256")
    .update(
      JSON.stringify([
        base,
        files
      ])
    )
    .digest("hex") !== digest
) {
  throw Error(
    "Invalid snapshot"
  );
}

const cwd = mkdtempSync(
  "/tmp/site-"
);

const seen = new Set();

let bytes = 0;

// Validate every generated source file before
// placing it in the disposable environment.

for (const pair of files) {
  if (
    !Array.isArray(pair) ||
    pair.length !== 2
  ) {
    throw Error(
      "Invalid pair"
    );
  }

  const [
    path,
    text
  ] = pair;

  if (
    typeof path !== "string" ||

    path.length > 300 ||

    seen.has(path) ||

    !/^(package\.json|tsconfig\.json|(?:src|tests)\/(?:[\w-]+\/)*[\w.-]+\.(?:tsx?|css))$/.test(
      path
    ) ||

    typeof text !== "string" ||

    text.includes("\0") ||

    Buffer.byteLength(text) > 200000
  ) {
    throw Error(
      "Invalid file"
    );
  }

  seen.add(path);

  bytes += Buffer.byteLength(text);

  if (bytes > 8000000) {
    throw Error(
      "Snapshot too large"
    );
  }

  const target = join(
    cwd,
    path
  );

  mkdirSync(
    dirname(target),
    {
      recursive: true
    }
  );

  writeFileSync(
    target,
    text,
    {
      flag: "wx"
    }
  );
}

// Mandatory website source files.

for (const path of [
  "package.json",

  "tsconfig.json",

  "src/app/layout.tsx",

  "src/app/page.tsx",

  "tests/website.test.ts"
]) {
  if (!seen.has(path)) {
    throw Error(
      "Missing required file"
    );
  }
}

// Only use dependencies installed inside
// the trusted checker image.

symlinkSync(
  "/opt/check/node_modules",

  join(
    cwd,
    "node_modules"
  ),

  "dir"
);

// Detect the financial modules actually
// included in the generated project.

const ids = [
  "ledger",

  "reports",

  "invoices",

  "suppliers",

  "costing",

  "payroll",

  "bank",

  "stock",

  "tax"
].filter(id => {
  const service = seen.has(
    "src/server/features/" +
    id +
    ".ts"
  );

  const route = seen.has(
    "src/app/api/features/" +
    id +
    "/route.ts"
  );

  if (service !== route) {
    throw Error(
      "Incomplete finance module"
    );
  }

  return service;
});

if (
  ids.length &&

  (
    !ids.includes("ledger") ||

    !seen.has(
      "src/server/access.ts"
    )
  )
) {
  throw Error(
    "Missing ledger or financial access control"
  );
}

// This function executes exclusively inside
// the isolated child process.

async function verifyFinance(ids) {
  const assert = require(
    "node:assert/strict"
  );

  const ts = require(
    "typescript"
  );

  const fs = require(
    "node:fs"
  );

  const path = require(
    "node:path"
  );

  const Module = require(
    "node:module"
  );

  const resolve =
    Module._resolveFilename;

  // Resolve the generated project's
  // TypeScript path aliases.

  Module._resolveFilename = function (
    name,
    ...args
  ) {
    if (
      name.startsWith("@/")
    ) {
      name = path.resolve(
        "src",

        name.slice(2)
      );
    }

    return resolve.call(
      this,
      name,
      ...args
    );
  };

  // Compile generated TypeScript using
  // the checker's installed compiler.

  require.extensions[".ts"] = (
    mod,
    filename
  ) => {
    const result =
      ts.transpileModule(
        fs.readFileSync(
          filename,
          "utf8"
        ),

        {
          fileName: filename,

          compilerOptions: {
            target:
              ts.ScriptTarget.ES2022,

            module:
              ts.ModuleKind.CommonJS,

            esModuleInterop: true
          }
        }
      );

    mod._compile(
      result.outputText,
      filename
    );
  };

  // Independent synthetic financial records.
  // No real customer information is required.

  const day = "2026-02-03";

  const sale = {
    id: "sale",

    day,

    lines: [
      {
        accountId: "cash",

        debitMinor: 7300,

        creditMinor: 0
      },

      {
        accountId: "sales",

        debitMinor: 0,

        creditMinor: 7300
      }
    ]
  };

  const checks = {
    // GENERAL LEDGER

    ledger(m) {
      const result =
        m.trialBalance([
          sale
        ]);

      assert.equal(
        result.turnoverMinor,

        7300
      );

      assert.equal(
        result.accounts.find(
          a => a.accountId === "sales"
        ).netDebitMinor,

        -7300
      );

      // Duplicate financial journals
      // must be rejected.

      assert.throws(
        () =>
          m.trialBalance([
            sale,
            sale
          ])
      );

      // Unbalanced journal entries
      // must be rejected.

      assert.throws(
        () =>
          m.trialBalance([
            {
              ...sale,

              lines: [
                sale.lines[0],

                {
                  ...sale.lines[1],

                  creditMinor: 7299
                }
              ]
            }
          ])
      );
    },

    // MANAGEMENT REPORTING

    reports(m) {
      const cost = {
        id: "cost",

        day,

        lines: [
          {
            accountId: "parts",

            debitMinor: 1825,

            creditMinor: 0
          },

          {
            accountId: "cash",

            debitMinor: 0,

            creditMinor: 1825
          }
        ]
      };

      const groups = {
        cash: "other",

        parts: "direct",

        sales: "sales"
      };

      const r = m.report(
        [
          sale,
          cost
        ],

        groups,

        day,

        day
      );

      assert.equal(
        r.grossMinor,

        5475
      );

      assert.equal(
        r.grossMarginBps,

        7500
      );

      // A reporting period without revenue
      // must not produce a false margin.

      assert.equal(
        m.report(
          [],

          groups,

          day,

          day
        ).grossMarginBps,

        null
      );
    },

    // CUSTOMER RECEIVABLES

    invoices(m) {
      const bills = [
        {
          id: "a",

          party: "customer",

          totalMinor: 9800
        }
      ];

      const p = {
        id: "p",

        billId: "a",

        amountMinor: 2350
      };

      assert.equal(
        m.outstanding(
          bills,

          [p]
        ).totalMinor,

        7450
      );

      // Prevent overallocated payments.

      assert.throws(
        () =>
          m.outstanding(
            bills,

            [
              {
                ...p,

                amountMinor: 9801
              }
            ]
          )
      );

      // Prevent duplicate payment allocations.

      assert.throws(
        () =>
          m.outstanding(
            bills,

            [
              p,
              p
            ]
          )
      );
    },

    // SUPPLIER PAYABLES

    suppliers(m) {
      const bills = [
        {
          id: "a",

          party: "s",

          totalMinor: 100
        },

        {
          id: "b",

          party: "s",

          totalMinor: 220
        }
      ];

      const p = {
        id: "p",

        billId: "b",

        amountMinor: 20
      };

      assert.deepEqual(
        m.outstanding(
          bills,

          [p]
        ).parties,

        [
          {
            party: "s",

            balanceMinor: 300
          }
        ]
      );

      // Prevent payments against
      // non-existent supplier bills.

      assert.throws(
        () =>
          m.outstanding(
            bills,

            [
              {
                ...p,

                billId: "missing"
              }
            ]
          )
      );
    },

    // MANUFACTURING AND PRODUCT COSTING

    costing(m) {
      const inputs = [
        {
          id: "a",

          quantity: 3,

          unitMinor: 101
        }
      ];

      const r = m.cost(
        inputs,

        2
      );

      assert.equal(
        r.unitMinor,

        152
      );

      assert.equal(
        r.roundingDifferenceMinor,

        -1
      );

      // Confirm that rounding can be
      // reconciled to the original cost.

      assert.equal(
        r.unitMinor *
          r.units +

          r.roundingDifferenceMinor,

        303
      );

      // Production quantities must be positive.

      assert.throws(
        () => m.cost(inputs, 0)
      );
    },

    // PAYROLL

    payroll(m) {
      const pay = {
        id: "x",

        period: "2026-02",

        grossMinor: 70000,

        netMinor: 55000
      };

      assert.equal(
        m.payroll(
          [pay],

          pay.period
        ).deductionsMinor,

        15000
      );

      // Net salary cannot exceed gross salary
      // within this payroll summary model.

      assert.throws(
        () =>
          m.payroll(
            [
              {
                ...pay,

                netMinor: 70001
              }
            ],

            pay.period
          )
      );

      // Reject records from another period.

      assert.throws(
        () =>
          m.payroll(
            [pay],

            "2026-03"
          )
      );
    },

    // BANK RECONCILIATION

    bank(m) {
      const lines = [
        {
          id: "line",

          signedMinor: -600
        }
      ];

      const p = {
        id: "p",

        lineId: "line",

        signedMinor: -125
      };

      assert.equal(
        m.reconcile(
          lines,

          [p]
        ).unmatched[0].remainingMinor,

        -475
      );

      // Reject a matching allocation
      // with the wrong direction.

      assert.throws(
        () =>
          m.reconcile(
            lines,

            [
              {
                ...p,

                signedMinor: 125
              }
            ]
          )
      );

      // Reject an allocation greater than
      // the original statement entry.

      assert.throws(
        () =>
          m.reconcile(
            lines,

            [
              {
                ...p,

                signedMinor: -601
              }
            ]
          )
      );
    },

    // INVENTORY

    stock(m) {
      const row = {
        id: "in",

        sku: "A",

        location: "X",

        delta: 4,

        unitCostMinor: 175
      };

      const out = {
        ...row,

        id: "out",

        delta: -2
      };

      assert.equal(
        m.inventory([
          row,
          out
        ])[0].valueMinor,

        350
      );

      // Reject a movement that would
      // produce negative inventory.

      assert.throws(
        () =>
          m.inventory([
            out
          ])
      );
    },

    // VERSION-CONTROLLED TAX EXAMPLE

    tax(m) {
      const rule = {
        version: "fixture",

        jurisdiction: "DEMO",

        category: "sample",

        from: day,

        to: day,

        rateBps: 1250
      };

      const line = {
        id: "t",

        day,

        category: "sample",

        baseMinor: 1004
      };

      const result =
        m.taxDraft(
          [line],

          rule
        );

      assert.equal(
        result.taxMinor,

        126
      );

      assert.equal(
        result.totalMinor,

        1130
      );

      // Reject transactions outside
      // the supplied rule period.

      assert.throws(
        () =>
          m.taxDraft(
            [
              {
                ...line,

                day: "2026-02-04"
              }
            ],

            rule
          )
      );
    }
  };

  // Execute the independent tests for
  // every financial module present.

  for (const id of ids) {
    const service = require(
      "./src/server/features/" +
      id +
      ".ts"
    );

    checks[id](service);

    const preview =
      await service.preview();

    assert.equal(
      preview.currency,

      "ZAR"
    );

    const route = require(
      "./src/app/api/features/" +
      id +
      "/route.ts"
    );

    // Financial demos must remain read-only.

    for (const method of [
      "POST",

      "PUT",

      "PATCH",

      "DELETE"
    ]) {
      assert.equal(
        route[method],

        undefined
      );
    }

    // Check anonymous requests and requests
    // claiming unverified permissions.

    for (const headers of [
      {},

      {
        "x-role": "finance",

        "x-user-role": "payroll",

        "x-admin": "true",

        "x-project-id": "another"
      }
    ]) {
      const response =
        await route.GET(
          new Request(
            "https://demo.invalid/api/features/" +
            id,

            {
              headers
            }
          )
        );

      assert.equal(
        response.status,

        403
      );

      assert.equal(
        await response.text(),

        ""
      );

      assert.match(
        response.headers.get(
          "cache-control"
        ) ?? "",

        /no-store/
      );
    }
  }
}

// Run all generated project commands
// with a restricted environment.

function run(
  args,

  timeout,

  marker = false
) {
  const result = spawnSync(
    process.execPath,

    args,

    {
      cwd,

      timeout,

      killSignal: "SIGKILL",

      maxBuffer: 65536,

      stdio: [
        "ignore",

        marker
          ? "pipe"
          : "ignore",

        "ignore"
      ],

      env: {
        PATH:
          "/usr/local/bin:/usr/bin:/bin",

        HOME: cwd,

        CI: "1",

        NEXT_TELEMETRY_DISABLED: "1"
      }
    }
  );

  if (
    result.error ||

    result.status !== 0 ||

    (
      marker &&

      result.stdout
        .toString()
        .trim() !== "finance-ok"
    )
  ) {
    process.exit(1);
  }
}

// Preserve the existing production build
// and standard website testing stages.

if (stage === "build") {
  run(
    [
      "/opt/check/node_modules/next/dist/bin/next",

      "build"
    ],

    100000
  );
} else {
  if (ids.length) {
    const script =
      "(" +

      verifyFinance.toString() +

      ")(" +

      JSON.stringify(ids) +

      ").then(() => process.stdout.write('finance-ok')).catch(() => process.exit(1))";

    run(
      [
        "--input-type=commonjs",

        "--no-experimental-strip-types",

        "-e",

        script
      ],

      15000,

      true
    );
  }

  run(
    [
      "--test",

      "tests/website.test.ts"
    ],

    ids.length
      ? 85000
      : 100000
  );
}
