import test from "node:test";

import assert from "node:assert/strict";

import {
  liveQuote,
  transition
} from "../src/lib/liveRevisionQuote.ts";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   LIVE REVISION REGRESSION TESTING
   ========================================== */

/* ==========================================
   TEST APPROVED PAGE QUOTATIONS
   ========================================== */

test(
  "Quote only distinct approved pages",

  () => {
    /* VALID TWO-PAGE QUOTATION */

    assert.deepEqual(
      liveQuote(
        4,

        [
          3,
          1
        ],

        " Edit "
      ),

      {
        pages: [
          1,
          3
        ],

        note:
          "Edit",

        currency:
          "ZAR",

        unitCents:
          2500,

        totalCents:
          5000
      }
    );

    /* REJECT INVALID PAGE SELECTIONS */

    for (
      const pages of [
        [],

        [1, 1],

        [5],

        [0],

        [1.5],

        ["2"]
      ]
    ) {
      assert.throws(
        () =>
          liveQuote(
            4,

            pages,

            "Edit"
          )
      );
    }

    /* REJECT INVALID CUSTOMER INSTRUCTIONS */

    for (
      const note of [
        " ",

        "x".repeat(601)
      ]
    ) {
      assert.throws(
        () =>
          liveQuote(
            4,

            [1],

            note
          )
      );
    }
  }
);

/* ==========================================
   TEST REQUEST STATE TRANSITIONS
   ========================================== */

test(
  "Duplicate requests are stable and stale confirmations fail",

  () => {
    /* CREATE A NEW REQUEST */

    assert.equal(
      transition(
        "empty",

        "submit",

        true
      ),

      "requested"
    );

    /* RECOGNISE A DUPLICATE REQUEST */

    assert.equal(
      transition(
        "requested",

        "submit",

        true
      ),

      "requested"
    );

    /* CANCEL AN UNPAID REQUEST */

    assert.equal(
      transition(
        "requested",

        "cancel",

        true
      ),

      "cancelled"
    );

    /* REJECT STALE CANCELLATION */

    assert.throws(
      () =>
        transition(
          "requested",

          "cancel",

          false
        )
    );

    /* REJECT STALE QUOTATION APPROVAL */

    assert.throws(
      () =>
        transition(
          "empty",

          "submit",

          false
        )
    );

    /* PREVENT CANCELLATION OF PAID REQUEST */

    assert.throws(
      () =>
        transition(
          "paid",

          "cancel",

          true
        )
    );
  }
);
