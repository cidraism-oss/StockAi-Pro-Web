import test from "node:test";

import assert from "node:assert/strict";

import {
  controls,
  paymentLink,
  returnKey
} from "../src/lib/revisionPaymentState.ts";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   REVISION PAYMENT STATE REGRESSION TESTS
   ========================================== */

const key =
  "a".repeat(64);

const reference =
  "stockai-revision-" + key;

/* ==========================================
   VERIFY PAYMENT RETURN REFERENCES
   ========================================== */

test(
  "Return references must agree",

  () => {
    assert.equal(
      returnKey(
        "?reference=" +

        reference +

        "&trxref=" +

        reference
      ),

      key
    );

    /* REJECT CONFLICTING REFERENCES */

    assert.equal(
      returnKey(
        "?reference=" +

        reference +

        "&trxref=other"
      ),

      ""
    );

    /* REJECT INVALID REFERENCES */

    assert.equal(
      returnKey(
        "?reference=short"
      ),

      ""
    );
  }
);

/* ==========================================
   VALIDATE CHECKOUT DESTINATION
   ========================================== */

test(
  "Checkout stays bound to the request",

  () => {
    const url =
      "https://checkout.paystack.com/abc";

    /* ACCEPT CORRECT CHECKOUT */

    assert.equal(
      paymentLink(
        {
          reference,

          url
        },

        key
      ),

      url
    );

    /* REJECT INCORRECT REQUEST */

    assert.throws(
      () =>
        paymentLink(
          {
            reference,

            url
          },

          "b".repeat(64)
        )
    );

    /* REJECT UNAPPROVED DESTINATION */

    assert.throws(
      () =>
        paymentLink(
          {
            reference,

            url:
              "https://example.org/pay"
          },

          key
        )
    );
  }
);

/* ==========================================
   VALIDATE CUSTOMER ACTION PERMISSIONS
   ========================================== */

test(
  "Paid and unknown states lock all actions",

  () => {
    for (
      const state of [
        "paid",

        "processing",

        "unknown"
      ]
    ) {
      assert.ok(
        Object.values(
          controls(state)
        ).every(
          v => !v
        )
      );
    }

    /* PREVENT CHECKOUT CANCELLATION */

    assert.equal(
      controls(
        "checkout"
      ).cancel,

      false
    );

    /* ALLOW PAYMENT VERIFICATION */

    assert.equal(
      controls(
        "checkout"
      ).verify,

      true
    );

    /* ALLOW APPROVED REQUEST CHECKOUT */

    assert.equal(
      controls(
        "requested"
      ).checkout,

      true
    );
  }
);
