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
   STOCKAI-PRO WEBSITE SECURITY TESTS
   ========================================== */

function fixture() {
  let now = 100000;

  let actor = {
    role:
      "customer",

    uid:
      "buyer"
  };

  let screened = 0;

  const rows = new Map();

  const events = [];

  /* ========================================
     SIMULATED FIRESTORE DATABASE
     ======================================== */

  const db = {
    doc:
      k => ({
        k,

        get:
          async () => ({
            data:
              () => rows.get(k)
          })
      }),

    collection:
      name => ({
        doc:
          () => ({
            name,

            collection:
              () => ({})
          })
      }),

    runTransaction:
      fn =>
        fn({
          getAll:
            (...refs) =>
              refs.map(
                r => ({
                  data:
                    () => rows.get(r.k)
                })
              ),

          set:
            (r, v) =>
              rows.set(
                r.k,
                v
              ),

          update:
            (r, v) =>
              Object.assign(
                rows.get(r.k),
                v
              ),

          create:
            (r, v) => {
              assert.equal(
                r.name,

                "coreGuardEvents"
              );

              events.push(v);
            }
        })
  };

  /* ========================================
     SIMULATED AUTHENTICATION AND BUILD GUARD
     ======================================== */

  const mocks = {
    "server-only": {},

    store: {
      database:
        () => db
    },

    identity: {
      identity:
        async () => actor
    },

    platform: {
      flags:
        () => ({})
    },

    buildGuard: {
      screen:
        async () => {
          screened++;

          return "block";
        }
    }
  };

  /* ========================================
     LOAD ACTUAL TYPESCRIPT IMPLEMENTATIONS
     ======================================== */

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
      "Date",
      "process",
      js
    )(
      out,

      k =>
        mocks[k.split("/").pop()] ??
        req(k),

      class extends Date {
        static now() {
          return now;
        }
      },

      {
        env: {
          FIREBASE_ADMIN_PROJECT_ID:
            "test"
        }
      }
    );

    return out;
  }

  for (
    const name of [
      "securityPolicy",

      "securityEvents",

      "securityRateLimit"
    ]
  ) {
    mocks[name] = load(
      "lib/" + name
    );
  }

  const {
    middleware,
    config
  } = load("middleware");

  const {
    NextRequest
  } = req("next/server");

  /* ========================================
     TEST CONTROL FUNCTIONS
     ======================================== */

  return {
    ...mocks.securityPolicy,

    config,

    rows,

    events,

    screened:
      () => screened,

    configure:
      (mode, n = 2) =>
        rows.set(
          "settings/websiteSecurity",

          {
            version:
              1,

            mode,

            requireScan:
              false,

            limits: {
              ...mocks.securityPolicy.limits,

              assistant:
                n
            }
          }
        ),

    run:
      (
        path = "/api/portal/assistant"
      ) =>
        middleware(
          new NextRequest(
            "https://test.org" + path,

            {
              method:
                "POST",

              headers: {
                "Content-Type":
                  "application/json"
              },

              body:
                '{"answers":"private text"}'
            }
          )
        ),

    tick:
      n => {
        now += n;
      },

    user:
      v => {
        actor = v;
      }
  };
}

/* ==========================================
   SECURITY POLICY VALIDATION
   ========================================== */

test(
  "Policy defaults, bounds and route coverage",

  () => {
    const f = fixture();

    assert.equal(
      f.policy(undefined).mode,

      "monitor"
    );

    /* Reject invalid configuration. */

    for (
      const n of [
        0,

        -1,

        1.1,

        601,

        "60"
      ]
    ) {
      f.configure(
        "enforce",

        n
      );

      assert.throws(
        () =>
          f.policy(
            f.rows.get(
              "settings/websiteSecurity"
            )
          )
      );
    }

    /* Validate middleware coverage. */

    for (
      const name of [
        "assistant",

        "voice-command",

        "brief",

        "accept",

        "estimate",

        "website-review",

        "website-preview-request",

        "product-images"
      ]
    ) {
      const path =
        "/api/portal/" + name;

      assert(
        f.config.matcher.includes(path)
      );

      assert(
        f.area(
          path,
          "POST"
        )
      );

      assert.equal(
        f.area(
          path,
          "GET"
        ),

        null
      );
    }

    assert.equal(
      f.area(
        "/api/portal/interview/analysis/",

        "POST"
      ),

      "build"
    );

    /* Preserve billing and support routes. */

    for (
      const path of [
        "/api/support",

        "/api/portal/website-renewals",

        "/api/webhooks/paystack",

        "/api/portal/website-payment"
      ]
    ) {
      assert.equal(
        f.area(
          path,
          "POST"
        ),

        null
      );
    }
  }
);

/* ==========================================
   MONITORING AND ENFORCEMENT TESTS
   ========================================== */

test(
  "Monitor and enforce share counters but record separate decisions",

  async () => {
    const f = fixture();

    f.configure(
      "monitor"
    );

    for (
      let i = 0;

      i < 5;

      i++
    ) {
      assert.equal(
        (
          await f.run()
        ).status,

        200
      );
    }

    /* One monitoring event per window. */

    assert.equal(
      f.events.length,

      1
    );

    assert.equal(
      f.events[0].action,

      "review"
    );

    /* Enable enforcement. */

    f.configure(
      "enforce"
    );

    f.tick(1200);

    const denied =
      await f.run();

    assert.equal(
      denied.status,

      429
    );

    assert.equal(
      denied.headers.get(
        "Retry-After"
      ),

      "59"
    );

    assert.equal(
      (
        await f.run()
      ).status,

      429
    );

    assert.equal(
      f.events.length,

      2
    );

    assert.equal(
      f.events[1].action,

      "block"
    );

    /* Ensure private request content is absent. */

    assert(
      !JSON.stringify(f.events)
        .includes("private text")
    );

    /* Advance beyond the request window. */

    f.tick(58800);

    assert.equal(
      (
        await f.run()
      ).status,

      200
    );
  }
);

/* ==========================================
   CUSTOMER AND OPERATION ISOLATION
   ========================================== */

test(
  "Separate customer and operation counters, preserve build screening",

  async () => {
    const f = fixture();

    f.configure(
      "enforce",

      1
    );

    assert.equal(
      (
        await f.run()
      ).status,

      200
    );

    assert.equal(
      (
        await f.run()
      ).status,

      429
    );

    /* Voice commands have a separate limit. */

    assert.equal(
      (
        await f.run(
          "/api/portal/voice-command"
        )
      ).status,

      200
    );

    /* Different customer receives own allowance. */

    f.user({
      uid:
        "other",

      role:
        "customer"
    });

    assert.equal(
      (
        await f.run()
      ).status,

      200
    );

    /* Existing website build restrictions. */

    assert.equal(
      (
        await f.run(
          "/api/portal/interview"
        )
      ).status,

      403
    );

    assert.equal(
      f.screened(),

      1
    );

    /* Unauthenticated customer. */

    f.user(null);

    assert.equal(
      (
        await f.run()
      ).status,

      403
    );
  }
);

/* ==========================================
   INVALID CONFIGURATION AND LEGACY RESTRICTIONS
   ========================================== */

test(
  "Invalid policy pauses protected requests and legacy builds stay paused",

  async () => {
    const f = fixture();

    f.configure(
      "invalid"
    );

    assert.equal(
      (
        await f.run()
      ).status,

      503
    );

    assert.equal(
      (
        await f.run(
          "/api/app-builder/worker"
        )
      ).status,

      503
    );
  }
);
