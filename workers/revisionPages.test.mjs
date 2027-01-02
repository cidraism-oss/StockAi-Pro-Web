import test from "node:test";

import assert from "node:assert/strict";

import {
  revisionPages,
  estimateLabel
} from "../src/lib/revisionPages.ts";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   REVISION PAGE REGRESSION TESTS
   ========================================== */

/* ==========================================
   VALIDATE CUSTOMER PAGE SELECTION
   ========================================== */

test(
  "Revision pages are distinct and bounded",

  () => {
    /* VALID PAGE SELECTION */

    assert.deepEqual(
      revisionPages(
        "100, 2,1"
      ),

      [
        1,
        2,
        100
      ]
    );

    /* INVALID PAGE SELECTIONS */

    for (
      const text of [
        "",
        "1,1",
        "0",
        "101",
        "2.5",
        "3,",
        "1e1",
        "-1"
      ]
    ) {
      assert.throws(
        () => revisionPages(text)
      );
    }
  }
);

/* ==========================================
   VALIDATE SERVER ESTIMATE INTEGRITY
   ========================================== */

test(
  "Only show matching server estimates",

  () => {
    const d = {
      project: "p",

      estimateOnly: true,

      pages: [
        1,
        3
      ],

      currency: "ZAR",

      unitCents: 2500,

      totalCents: 5000
    };

    /* VALID TWO-PAGE ESTIMATE */

    assert.match(
      estimateLabel(
        d,

        "p",

        [
          1,
          3
        ]
      ),

      /R50\.00/
    );

    /* REJECT INCORRECT ESTIMATES */

    for (
      const patch of [
        {
          project: "x"
        },

        {
          pages: [
            1,
            2
          ]
        },

        {
          totalCents: 50
        },

        {
          estimateOnly: false
        },

        {
          currency: "USD"
        }
      ]
    ) {
      assert.throws(
        () =>
          estimateLabel(
            {
              ...d,

              ...patch
            },

            "p",

            [
              1,
              3
            ]
          )
      );
    }
  }
);
