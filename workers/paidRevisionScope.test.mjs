import test from "node:test";

import assert from "node:assert/strict";

import {
  paidScope
} from "../src/lib/paidRevisionScope.ts";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   PAID REVISION SCOPE REGRESSION TESTS
   ========================================== */

const entries = [
  "src/app/page.tsx",

  "src/app/page-3/page.tsx",

  "src/app/api/route.ts"
].map(
  path => ({
    path,

    digest:
      "a".repeat(64)
  })
);

/* ==========================================
   VERIFY APPROVED PAGE FILE MAPPING
   ========================================== */

test(
  "Map only paid pages to existing page files",

  () => {
    const plan = paidScope(
      [
        1,
        3
      ],

      "Change the banner",

      entries
    );

    assert.equal(
      plan.state,

      "scoped"
    );

    assert.deepEqual(
      plan.targets.map(
        t => t.path
      ),

      entries
        .slice(0, 2)
        .map(
          e => e.path
        )
    );

    /* REJECT DUPLICATE PAGE NUMBERS */

    assert.throws(
      () =>
        paidScope(
          [
            1,
            1
          ],

          "Edit",

          entries
        )
    );

    /* REJECT INVALID PAGE NUMBER */

    assert.throws(
      () =>
        paidScope(
          [0],

          "Edit",

          entries
        )
    );
  }
);

/* ==========================================
   VERIFY SOURCE INTEGRITY REQUIREMENTS
   ========================================== */

test(
  "Missing, duplicate or damaged entries hold the whole request",

  () => {
    for (
      const files of [
        entries.slice(0, 1),

        [
          ...entries,

          entries[0]
        ],

        [
          entries[0],

          {
            ...entries[1],

            digest:
              "bad"
          }
        ]
      ]
    ) {
      const plan = paidScope(
        [
          1,
          3
        ],

        "Change the banner",

        files
      );

      assert.equal(
        plan.state,

        "review"
      );

      assert.deepEqual(
        plan.targets,

        []
      );
    }
  }
);

/* ==========================================
   VERIFY SHARED CHANGE PROTECTION
   ========================================== */

test(
  "Shared changes require review",

  () => {
    for (
      const note of [
        "Update all pages",

        "Translate the footer",

        "Change checkout"
      ]
    ) {
      assert.equal(
        paidScope(
          [1],

          note,

          entries
        ).state,

        "review"
      );
    }
  }
);
