import test from "node:test";

import assert from "node:assert/strict";

import {
  digest,

  unpack
} from "./paidCandidate.mjs";

import {
  typeRepair
} from "./paidTypeRepair.mjs";

import {
  previewPackage,

  reviewId
} from "./paidPreviewPackage.mjs";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   REPAIR PREVIEW REGRESSION TESTS
   ========================================== */

const path =
  "src/app/page.tsx";

const base =
  "source-v1-" +

  "a".repeat(64);

const files = new Map([
  [
    path,

    'import type { FC } from "react";\n' +
    'type Props={children: ReactNode};'
  ]
]);

const targets = [
  {
    path
  }
];

const issues = [
  {
    path,

    line:
      2,

    code:
      "TS2304"
  }
];

/* ==========================================
   GENERATE INTERNAL TEST REPAIR
   ========================================== */

const fix = typeRepair(
  files,

  targets,

  issues,

  base
);

const c = {
  key:
    "k",

  state:
    "repair_review",

  base,

  image:
    "a".repeat(64),

  checkedAt:
    123,

  executionAuthorised:
    false,

  deploymentAuthorised:
    false,

  issues,

  digest:
    digest([
      base,

      [...files]
    ]),

  repair: {
    ...fix.patch,

    approved:
      false,

    passed:
      true,

    errors:
      []
  }
};

c.checkedDigest = c.digest;

/* ==========================================
   VERIFY REPAIR RECONSTRUCTION
   ========================================== */

test(
  "Rebuild only the tested repair and preserve original",

  () => {
    const {
      manifest,

      parts
    } = previewPackage(
      c,

      files,

      targets,

      reviewId(c)
    );

    /* VERIFY REPAIRED SOURCE */

    assert.deepEqual(
      unpack(
        manifest,

        parts
      ),

      fix.files
    );

    /* CONFIRM TESTED PACKAGE IDENTITY */

    assert.equal(
      manifest.digest,

      fix.patch.candidate
    );

    /* ORIGINAL SOURCE REMAINS UNCHANGED */

    assert.equal(
      digest([
        base,

        [...files]
      ]),

      c.digest
    );
  }
);

/* ==========================================
   REJECT INVALID APPROVAL CONDITIONS
   ========================================== */

test(
  "Reject stale decisions, failed tests and changed repairs",

  () => {
    /* REJECT OUTDATED REPAIR APPROVAL */

    assert.throws(
      () =>
        previewPackage(
          c,

          files,

          targets,

          "old"
        )
    );

    for (
      const patch of [
        {
          passed:
            false
        },

        {
          candidate:
            "wrong"
        },

        {
          types:
            ["CSSProperties"]
        },

        {
          approved:
            true
        }
      ]
    ) {
      const row = {
        ...c,

        repair: {
          ...c.repair,

          ...patch
        }
      };

      assert.throws(
        () =>
          previewPackage(
            row,

            files,

            targets,

            reviewId(row)
          )
      );
    }
  }
);

/* ==========================================
   VERIFY CLEAN BUILD PREVIEW REQUIREMENTS
   ========================================== */

test(
  "Clean packages must have no outstanding repair",

  () => {
    const row = {
      ...c,

      state:
        "checks_passed"
    };

    /* REJECT UNRESOLVED REPAIR */

    assert.throws(
      () =>
        previewPackage(
          row,

          files,

          targets,

          null
        )
    );

    /* ACCEPT CLEAN PACKAGE */

    const {
      manifest,

      parts
    } = previewPackage(
      {
        ...row,

        repair:
          null
      },

      files,

      targets,

      null
    );

    assert.deepEqual(
      unpack(
        manifest,

        parts
      ),

      files
    );
  }
);
