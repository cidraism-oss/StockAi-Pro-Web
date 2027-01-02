import test from "node:test";

import assert from "node:assert/strict";

import {
  checkoutLink,
  paidDate
} from "../src/lib/revisionGateway.ts";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   REVISION PAYMENT REGRESSION TESTS
   ========================================== */

/* ==========================================
   VALIDATE HOSTED CHECKOUT ADDRESSES
   ========================================== */

test(
  "Only accept hosted Paystack checkout URLs",

  () => {
    const url =
      "https://checkout.paystack.com/abc";

    assert.equal(
      checkoutLink(url),

      url
    );

    /* REJECT UNSUPPORTED CHECKOUT ADDRESSES */

    for (
      const bad of [
        "http://checkout.paystack.com/abc",

        "https://checkout.paystack.com.example.org/a",

        "https://user@checkout.paystack.com/a",

        "https://checkout.paystack.com/"
      ]
    ) {
      assert.throws(
        () => checkoutLink(bad)
      );
    }
  }
);

/* ==========================================
   VALIDATE COMMERCIAL PAYMENT DETAILS
   ========================================== */

test(
  "Match successful live payment to reference, customer, currency and cents",

  () => {
    const p = {
      status:
        "success",

      domain:
        "live",

      currency:
        "ZAR",

      reference:
        "ref",

      amount:
        5000,

      customer: {
        email:
          "Buyer@example.org"
      },

      paid_at:
        "2026-12-01T10:00:00Z"
    };

    const check = patch =>
      paidDate(
        {
          ...p,

          ...patch
        },

        "ref",

        "buyer@example.org",

        5000
      );

    /* VALID PAYMENT */

    assert.equal(
      check({}).getTime(),

      Date.parse(
        p.paid_at
      )
    );

    /* REJECT INCORRECT PAYMENT INFORMATION */

    for (
      const patch of [
        {
          status: "pending"
        },

        {
          domain: "test"
        },

        {
          currency: "USD"
        },

        {
          reference: "other"
        },

        {
          amount: 50
        },

        {
          customer: {
            email:
              "other@example.org"
          }
        },

        {
          paid_at:
            "invalid"
        }
      ]
    ) {
      assert.throws(
        () => check(patch)
      );
    }
  }
);
