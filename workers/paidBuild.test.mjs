import test from "node:test";

import assert from "node:assert/strict";

import {
  digest,

  compareFiles,

  unpack
} from "./paidCandidate.mjs";

import {
  verdict
} from "./paidBuild.mjs";

import {
  appendText
} from "../src/lib/paidTextEdit.ts";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   PAID BUILD REGRESSION TESTS
   ========================================== */

/* ==========================================
   PREPARE ORIGINAL WEBSITE SOURCE
   ========================================== */

const path =
  "src/app/page.tsx";

const text =
  "export default function Page(){return (<main>Hi</main>);}";

const before = new Map([
  [
    path,

    text
  ],

  [
    "src/app/layout.tsx",

    "layout"
  ]
]);

const after =
  new Map(before);

const edit = {
  kind:
    "heading",

  text:
    "Welcome"
};

after.set(
  path,

  appendText(
    text,

    edit.kind,

    edit.text
  )
);

const target = {
  path,

  page:
    1,

  digest:
    digest(text)
};

const draft = {
  method:
    "local",

  edit,

  changes: [
    {
      ...target,

      resultDigest:
        digest(
          after.get(path)
        )
    }
  ]
};

/* ==========================================
   VERIFY CUSTOMER REVISION BOUNDARIES
   ========================================== */

test(
  "Reject changes outside the paid pages",

  () => {
    const check = files =>
      compareFiles(
        before,

        files,

        [target],

        draft,

        'Add heading "Welcome"'
      );

    /* ACCEPT CORRECT MODIFICATION */

    assert.equal(
      check(after),

      after
    );

    /* REJECT UNAUTHORISED LAYOUT CHANGE */

    assert.throws(
      () =>
        check(
          new Map(after).set(
            "src/app/layout.tsx",

            "other"
          )
        )
    );

    /* REJECT MISSING CUSTOMER MODIFICATION */

    assert.throws(
      () =>
        check(before)
    );
  }
);

/* ==========================================
   VERIFY WEBSITE PACKAGE INTEGRITY
   ========================================== */

test(
  "Package bytes match the manifest",

  () => {
    const base =
      "source-v1-" +

      "a".repeat(64);

    const bytes =
      Buffer.from(text);

    const record = {
      base,

      bytes:
        bytes.length,

      count:
        1,

      digest:
        digest([
          base,

          [
            [
              path,

              text
            ]
          ]
        ]),

      entries: [
        {
          path,

          size:
            bytes.length,

          digest:
            digest(text)
        }
      ]
    };

    /* VERIFY CORRECT SOURCE EXTRACTION */

    assert.equal(
      unpack(
        record,

        [bytes]
      ).get(path),

      text
    );

    /* SIMULATE DAMAGED SOURCE */

    bytes[0] ^= 1;

    assert.throws(
      () =>
        unpack(
          record,

          [bytes]
        )
    );
  }
);

/* ==========================================
   VERIFY ISOLATED BUILD RESULT HANDLING
   ========================================== */

test(
  "Only matching clean results pass",

  () => {
    const result = {
      digest:
        "x",

      passed:
        true,

      errors:
        []
    };

    /* VALID BUILD RESULT */

    assert.equal(
      verdict(
        result,

        "x"
      ),

      "checks_passed"
    );

    /* INCORRECT SOURCE FINGERPRINT */

    assert.equal(
      verdict(
        result,

        "y"
      ),

      "review"
    );

    /* CONFLICTING TEST RESPONSE */

    assert.equal(
      verdict(
        {
          ...result,

          errors:
            [{}]
        },

        "x"
      ),

      "review"
    );

    /* FAILED BUILD RESULT */

    assert.equal(
      verdict(
        {
          ...result,

          passed:
            false,

          errors:
            [{}]
        },

        "x"
      ),

      "checks_failed"
    );
  }
);
