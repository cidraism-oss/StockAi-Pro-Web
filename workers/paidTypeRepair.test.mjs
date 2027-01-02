import test from "node:test";

import assert from "node:assert/strict";

import ts from "typescript";

import {
  typeRepair
} from "./paidTypeRepair.mjs";

import {
  diagnostics
} from "./paidRepairCheck.mjs";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   INTERNAL REPAIR REGRESSION TESTS
   ========================================== */

const path =
  "src/app/page.tsx";

const source =
  'import type { FC } from "react";\n' +
  'type Props = { children: ReactNode };';

const files = new Map([
  [
    path,

    source
  ]
]);

const issue = {
  path,

  line:
    2,

  code:
    "TS2304"
};

/* ==========================================
   VERIFY INTERNAL TYPE REPAIR
   ========================================== */

test(
  "Repair adds a type-only import without rewriting the page",

  () => {
    const fix =
      typeRepair(
        files,

        [
          {
            path
          }
        ],

        [
          issue
        ],

        "base"
      );

    /* ORIGINAL SOURCE MUST REMAIN UNCHANGED */

    assert.equal(
      files.get(path),

      source
    );

    /* EXPECTED REPAIR */

    assert.equal(
      fix.files.get(path),

      'import type { ReactNode } from "react";\n' +
      source
    );

    /* ======================================
       VERIFY EMITTED JAVASCRIPT IS UNCHANGED
       ====================================== */

    const emit = s =>
      ts.transpileModule(
        s,

        {
          compilerOptions: {
            module:
              ts.ModuleKind.ESNext
          }
        }
      ).outputText;

    assert.equal(
      emit(
        fix.files.get(path)
      ),

      emit(source)
    );

    /* PREVENT DUPLICATE REPAIR */

    assert.equal(
      typeRepair(
        fix.files,

        [
          {
            path
          }
        ],

        [
          {
            ...issue,

            line:
              3
          }
        ],

        "base"
      ),

      null
    );
  }
);

/* ==========================================
   VERIFY DIAGNOSTIC RESTRICTIONS
   ========================================== */

test(
  "Reject unrelated diagnostics and strip raw error text",

  () => {
    /* UNAPPROVED FILE TARGET */

    assert.equal(
      typeRepair(
        files,

        [],

        [
          issue
        ],

        "base"
      ),

      null
    );

    /* INVALID OR UNSUPPORTED ERRORS */

    for (
      const patch of [
        {
          line:
            0
        },

        {
          line:
            99
        },

        {
          code:
            "TS1005"
        },

        {
          path:
            "compiler"
        }
      ]
    ) {
      assert.equal(
        typeRepair(
          files,

          [
            {
              path
            }
          ],

          [
            {
              ...issue,

              ...patch
            }
          ],

          "base"
        ),

        null
      );
    }

    /* REMOVE RAW ERROR MESSAGES */

    assert.deepEqual(
      diagnostics([
        {
          ...issue,

          message:
            "private"
        }
      ]),

      [
        issue
      ]
    );

    /* REJECT EXCESSIVE ERROR COLLECTIONS */

    assert.deepEqual(
      diagnostics(
        Array(51).fill(issue)
      ),

      []
    );
  }
);
