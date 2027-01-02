import test from "node:test";

import assert from "node:assert/strict";

import {
  checkPaid
} from "./paidBuild.mjs";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   AUTOMATED REPAIR WORKFLOW TESTS
   ========================================== */

async function simulate(
  mode
) {
  const path =
    "src/app/page.tsx";

  const ref = {
    id:
      "job"
  };

  const data = {
    state:
      "pending_build",

    digest:
      "original",

    base:
      "base"
  };

  /* ========================================
     SIMULATE FIRESTORE DOCUMENT
     ======================================== */

  const row = {
    id:
      "job",

    ref,

    get:
      k => data[k]
  };

  const jobs = {
    where() {
      return this;
    },

    limit() {
      return this;
    }
  };

  /* ========================================
     SIMULATE FIRESTORE TRANSACTION
     ======================================== */

  const tx = {
    getAll:
      async () => [
        {
          get:
            () => true
        },

        {
          exists:
            true,

          get:
            () => false
        }
      ],

    get:
      async r =>
        r === jobs

          ? {
              docs:
                [row]
            }

          : r === ref

            ? row

            : {
                get:
                  () => [
                    {
                      path
                    }
                  ]
              },

    update:
      (_, patch) =>
        Object.assign(
          data,

          patch
        )
  };

  const db = {
    collection:
      () => jobs,

    doc:
      s => s,

    runTransaction:
      fn => fn(tx)
  };

  let calls = 0;

  /* ========================================
     SIMULATE ISOLATED BUILD RUNNER
     ======================================== */

  const api = {
    isolatedCheck:
      () =>
        async ({
          digest
        }) => {
          calls++;

          /* INITIAL COMPILATION FAILURE */

          if (calls === 1) {
            return {
              digest,

              passed:
                false,

              errors: [
                {
                  path,

                  line:
                    2,

                  code:
                    "TS2304"
                }
              ]
            };
          }

          /* SIMULATE TEMPORARY RUNNER FAILURE */

          if (mode === "timeout") {
            throw Error();
          }

          /* RETURN REPAIR TEST RESULT */

          return {
            digest:
              mode === "wrong"

                ? "other"

                : digest,

            passed:
              true,

            errors:
              []
          };
        }
  };

  /* ========================================
     PREPARE SAMPLE WEBSITE SOURCE
     ======================================== */

  const files = new Map([
    [
      path,

      'import type { FC } from "react";\n' +
      'type P={children: ReactNode};'
    ]
  ]);

  /* ========================================
     EXECUTE SIMULATED DEVELOPMENT WORKER
     ======================================== */

  await checkPaid(
    db,

    "a".repeat(64),

    new AbortController().signal,

    api,

    async () => files
  );

  /* INITIAL TEST AND REPAIR TEST */

  assert.equal(
    calls,

    2
  );

  /* PREVENT AUTOMATIC PUBLICATION */

  assert.equal(
    data.deploymentAuthorised,

    false
  );

  assert.equal(
    data.executionAuthorised,

    false
  );

  return data;
}

/* ==========================================
   VERIFY SUCCESSFUL REPAIR PROCESSING
   ========================================== */

test(
  "Clean repair waits for approval",

  async () => {
    const d =
      await simulate("clean");

    assert.equal(
      d.state,

      "repair_review"
    );

    assert.equal(
      d.repair.approved,

      false
    );

    assert.equal(
      d.digest,

      "original"
    );
  }
);

/* ==========================================
   VERIFY FAILED AND INTERRUPTED REPAIRS
   ========================================== */

test(
  "Wrong digest fails and interrupted runner retries",

  async () => {
    assert.equal(
      (
        await simulate("wrong")
      ).state,

      "checks_failed"
    );

    assert.equal(
      (
        await simulate("timeout")
      ).state,

      "pending_build"
    );
  }
);
