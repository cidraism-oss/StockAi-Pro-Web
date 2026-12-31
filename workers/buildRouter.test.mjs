import test from "node:test";

import assert from "node:assert/strict";

import {
  routeBuild
} from "../src/lib/buildRouter.ts";

/* ==========================================
   STOCKAI-PRO

   AUTOMATIC DEVELOPMENT ROUTING TESTS
   ========================================== */

const miss = async () => ({
  kind: "miss"
});

const hit = async () => ({
  kind: "candidate",

  value: "valid"
});

const bad = async () => ({
  kind: "candidate",

  value: "broken"
});

const forbidden = async () =>
  assert.fail(
    "unexpected paid call"
  );

const run = overrides =>
  routeBuild({
    authorise:
      async () => true,

    reuse:
      miss,

    assemble:
      miss,

    repair:
      miss,

    validate:
      async x =>
        x === "valid"
          ? "pass"
          : "retry",

    external:
      forbidden,

    ...overrides
  });

/* ==========================================
   TEST 01

   REUSE EXISTING VALIDATED CODE
   ========================================== */

test(
  "reuse wins without other steps",

  async () => {
    assert.deepEqual(
      (
        await run({
          reuse: hit
        })
      ).tried,

      ["reuse"]
    );
  }
);

/* ==========================================
   TEST 02

   INDEPENDENT INTERNAL ASSEMBLY
   ========================================== */

test(
  "assembly works without credentials",

  async () => {
    assert.equal(
      (
        await run({
          assemble: hit
        })
      ).stage,

      "assemble"
    );
  }
);

/* ==========================================
   TEST 03

   INTERNAL REPAIR BEFORE EXTERNAL AI
   ========================================== */

test(
  "internal repair precedes paid work",

  async () => {
    assert.equal(
      (
        await run({
          assemble: bad,

          repair: hit
        })
      ).stage,

      "repair"
    );
  }
);

/* ==========================================
   TEST 04

   EXTERNAL AI UNAVAILABLE
   ========================================== */

test(
  "no provider holds an unsupported request",

  async () => {
    assert.equal(
      (
        await run({
          external: undefined
        })
      ).reason,

      "internal-limit"
    );
  }
);

/* ==========================================
   TEST 05

   PREVENT UNCONTROLLED EXTERNAL RETRIES
   ========================================== */

test(
  "one final fallback and no retry loop",

  async () => {
    let calls = 0;

    const result = await run({
      assemble: bad,

      external: () => {
        calls++;

        return bad();
      }
    });

    assert.equal(
      calls,

      1
    );

    assert.equal(
      result.status,

      "held"
    );

    assert.deepEqual(
      result.tried,

      [
        "reuse",
        "assemble",
        "repair",
        "external"
      ]
    );
  }
);

/* ==========================================
   TEST 06

   VALIDATE EXTERNAL AI RESPONSES
   ========================================== */

test(
  "successful fallback still needs validation",

  async () => {
    assert.equal(
      (
        await run({
          external: hit
        })
      ).stage,

      "external"
    );
  }
);

/* ==========================================
   TEST 07

   PREVENT POLICY BYPASS
   ========================================== */

test(
  "policy rejection stops escalation",

  async () => {
    assert.equal(
      (
        await run({
          reuse: bad,

          validate:
            async () =>
              "stop"
        })
      ).reason,

      "validation"
    );
  }
);

/* ==========================================
   TEST 08

   RECHECK AUTHORISATION BEFORE RELEASE
   ========================================== */

test(
  "revoked access blocks release",

  async () => {
    let checks = 0;

    assert.equal(
      (
        await run({
          reuse: hit,

          authorise:
            async () =>
              ++checks === 1
        })
      ).reason,

      "access"
    );
  }
);

/* ==========================================
   TEST 09

   PREVENT UNEXPECTED EXTERNAL EXPENDITURE
   ========================================== */

test(
  "errors do not trigger spending",

  async () => {
    await assert.rejects(
      run({
        reuse: async () => {
          throw Error(
            "offline"
          );
        }
      }),

      /offline/
    );
  }
);

/* ==========================================
   TEST 10

   PRESERVE PROVIDER EXPENDITURE RESTRICTIONS
   ========================================== */

test(
  "budget hold is preserved",

  async () => {
    assert.equal(
      (
        await run({
          external:
            async () => ({
              kind: "stop",

              reason: "budget"
            })
        })
      ).reason,

      "budget"
    );
  }
);

/* ==========================================
   TEST 11

   PRIORITISE LOCAL AI BEFORE EXTERNAL AI
   ========================================== */

test(
  "local model wins before external AI",

  async () => {
    assert.equal(
      (
        await run({
          local: hit
        })
      ).stage,

      "local"
    );
  }
);

/* ==========================================
   TEST 12

   EXTERNAL FALLBACK AFTER INVALID LOCAL OUTPUT
   ========================================== */

test(
  "invalid local output can fall back once",

  async () => {
    const result = await run({
      local: bad,

      external: hit
    });

    assert.deepEqual(
      result.tried,

      [
        "reuse",
        "assemble",
        "local",
        "external"
      ]
    );

    assert.equal(
      result.stage,

      "external"
    );
  }
);

/* ==========================================
   TEST 13

   PREVENT RESTRICTED DATA FROM BEING
   TRANSFERRED TO EXTERNAL AI
   ========================================== */

test(
  "local policy stop prevents external transfer",

  async () => {
    const local = async () => ({
      kind: "stop",

      reason: "private"
    });

    assert.equal(
      (
        await run({
          local
        })
      ).reason,

      "private"
    );
  }
);
