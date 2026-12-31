import test from "node:test";

import assert from "node:assert/strict";

import {
  readFileSync
} from "node:fs";

import {
  createHash
} from "node:crypto";

import ts from "typescript";

import * as router from
  "../src/lib/buildRouter.ts";

/* ==========================================
   STOCKAI-CORE DEVELOPMENT EXPENDITURE TESTS
   ========================================== */

function fixture() {
  const rows = new Map();

  let calls = 0;

  /* SIMULATED FIRESTORE */

  const db = {
    collection(name) {
      assert.equal(
        name,
        "coreBuildSpend"
      );

      return {
        doc: id => ({
          id,

          update:
            async data =>
              Object.assign(
                rows.get(id),
                data
              )
        })
      };
    },

    runTransaction:
      fn =>
        fn({
          get:
            async ref => ({
              exists:
                rows.has(ref.id)
            }),

          create(ref, data) {
            assert.equal(
              rows.has(ref.id),
              false
            );

            rows.set(
              ref.id,
              data
            );
          }
        })
  };

  /* SIMULATED AI PROVIDER */

  const ai = {
    routes: () => [
      {
        provider: "openai",
        model: "mock",
        input: 10000,
        output: 20000
      }
    ],

    externalBuildRequest:
      async () => ({
        incoming: 100,
        outgoing: 10,
        value: "ok"
      })
  };

  const modules = {
    "server-only": {},

    "node:crypto": {
      createHash
    },

    "./buildRouter": router,

    "./aiProviders": {
      routes:
        () => ai.routes(),

      externalBuildRequest:
        () => {
          calls++;

          return ai.externalBuildRequest();
        }
    }
  };

  /* LOAD REAL DEVELOPMENT EXPENDITURE CODE */

  const src = readFileSync(
    new URL(
      "../src/lib/buildSpend.ts",
      import.meta.url
    ),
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

  const api = {};

  new Function(
    "require",
    "exports",
    js
  )(
    key => modules[key],
    api
  );

  const miss =
    async () => ({
      kind: "miss"
    });

  const request = {
    job: "j",
    operation: "op",
    task: "plan",
    instructions: "plan",
    input: "{}",
    schema: {},
    limit: 256,

    externalEnabled:
      async () => true
  };

  const run = (
    steps = {}
  ) =>
    api.runBuildTask(
      db,
      request,

      {
        authorise:
          async () => true,

        reuse: miss,

        assemble: miss,

        repair: miss,

        validate:
          async () => "pass",

        ...steps
      }
    );

  return {
    ai,
    request,
    run,
    rows,

    calls:
      () => calls,

    row:
      () => [...rows.values()][0]
  };
}

/* ==========================================
   TEST 01

   INTERNAL PROCESSING INCURS NO PROVIDER COST
   ========================================== */

test(
  "internal success never opens a spend record",

  async () => {
    const f = fixture();

    const result = await f.run({
      assemble:
        async () => ({
          kind: "candidate",
          value: {}
        })
    });

    assert.equal(
      result.stage,
      "assemble"
    );

    assert.equal(
      f.rows.size,
      0
    );

    assert.equal(
      f.calls(),
      0
    );
  }
);

/* ==========================================
   TEST 02

   PREVENT DUPLICATE CHARGING
   ========================================== */

test(
  "meter once per operation and round up cents",

  async () => {
    const f = fixture();

    assert.equal(
      (await f.run()).stage,
      "external"
    );

    assert.equal(
      f.row().costCents,
      2
    );

    assert.equal(
      (await f.run()).reason,
      "check-existing-operation"
    );

    assert.equal(
      f.calls(),
      1
    );
  }
);

/* ==========================================
   TEST 03

   DISABLED OR UNAVAILABLE PROVIDER
   ========================================== */

test(
  "disabled or missing provider creates no charge",

  async () => {
    const f = fixture();

    f.request.externalEnabled =
      async () => false;

    assert.equal(
      (await f.run()).reason,
      "external-disabled"
    );

    f.request.externalEnabled =
      async () => true;

    f.ai.routes =
      () => [];

    assert.equal(
      (await f.run()).reason,
      "provider-unavailable"
    );

    assert.equal(
      f.calls(),
      0
    );
  }
);

/* ==========================================
   TEST 04

   PROVIDER TIMEOUT RECONCILIATION
   ========================================== */

test(
  "timeout requires reconciliation before another call",

  async () => {
    const f = fixture();

    f.ai.externalBuildRequest =
      async () => {
        throw Error(
          "timeout"
        );
      };

    await assert.rejects(
      f.run(),
      /timeout/
    );

    assert.equal(
      f.row().status,
      "review"
    );

    assert.equal(
      (await f.run()).status,
      "held"
    );

    assert.equal(
      f.calls(),
      1
    );
  }
);

/* ==========================================
   TEST 05

   PROVIDER RATE LIMIT RECORDING
   ========================================== */

test(
  "rate limit is recorded separately",

  async () => {
    const f = fixture();

    f.ai.externalBuildRequest =
      async () => null;

    assert.equal(
      (await f.run()).reason,
      "rate-limited"
    );

    assert.equal(
      f.row().status,
      "rate-limited"
    );
  }
);

/* ==========================================
   TEST 06

   RECORD CHARGED BUT INVALID OUTPUT
   ========================================== */

test(
  "rejected provider output still counts as usage",

  async () => {
    const f = fixture();

    assert.equal(
      (
        await f.run({
          validate:
            async () => "stop"
        })
      ).status,

      "held"
    );

    assert.equal(
      f.row().costCents,
      2
    );
  }
);
