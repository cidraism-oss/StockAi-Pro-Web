import test from "node:test";

import assert from "node:assert/strict";

import {
  validate,
  quote,
  options,
  recipients,
  message,
  matches
} from "../src/lib/fulfilment.ts";

const s = validate({
  pickup:
    "Depot",

  courier:
    "dispatch@example.com",

  enabled:
    true,

  rates: [
    {
      label:
        "Express",

      minor:
        9950
    }
  ],

  parcels: [
    {
      sku:
        "XL",

      height:
        20,

      length:
        40,

      width:
        10,

      grams:
        500
    }
  ]
});

const c = {
  index:
    0,

  minor:
    9950,

  version:
    "v1",

  address:
    "10 Main Street",

  phone:
    "0821234567"
};

const lines = [
  {
    sku:
      "XL",

    quantity:
      2,

    name:
      "Shirt",

    priceMinor:
      20000
  }
];

const order = (
  choice = c,
  settings = s
) =>
  quote(
    settings,
    "v1",
    choice,
    "ZAR",
    lines
  );

test(
  "public rates omit courier and pickup",

  () =>
    assert.deepEqual(
      Object.keys(
        options(s, "v1")
      ),

      [
        "version",
        "rates",
        "eligible"
      ]
    )
);

test(
  "collection is free and excludes courier",

  () => {
    assert.equal(
      order({
        index: -1
      }).minor,

      0
    );

    assert.deepEqual(
      recipients(
        "paid",
        "Collection"
      ),

      [
        "buyer",
        "owner"
      ]
    );
  }
);

test(
  "block stale, altered or incomplete quotes",

  () => {
    for (
      const change of [
        {
          minor: 1
        },

        {
          index: 3
        },

        {
          address: ""
        },

        {
          version: "v0"
        },

        {
          phone: "invalid"
        }
      ]
    ) {
      assert.throws(
        () =>
          order({
            ...c,
            ...change
          })
      );
    }

    for (
      const change of [
        {
          enabled: false
        },

        {
          parcels: []
        }
      ]
    ) {
      assert.throws(
        () =>
          order(
            c,

            {
              ...s,
              ...change
            }
          )
      );
    }

    assert.throws(
      () =>
        validate({
          ...s,

          parcels: [
            ...s.parcels,
            ...s.parcels
          ]
        })
    );
  }
);

test(
  "both payment paths must cover the fee once",

  () => {
    assert.ok(
      matches(
        40000,
        9950,
        49950
      )
    );

    assert.ok(
      !matches(
        40000,
        9950,
        40000
      )
    );

    assert.ok(
      !matches(
        40000,
        -5,
        39995
      )
    );
  }
);

test(
  "no dispatch before confirmed live payment",

  () => {
    for (
      const status of [
        "test_verified",
        "pending",
        "unpaid",
        "paid_after_cancellation"
      ]
    ) {
      assert.deepEqual(
        recipients(
          status,
          "Delivery"
        ),

        []
      );
    }

    assert.deepEqual(
      recipients(
        "paid",
        "Delivery"
      ),

      [
        "buyer",
        "owner",
        "courier"
      ]
    );
  }
);

test(
  "separate receipt and courier details",

  () => {
    const mail = (role) =>
      message(
        role,

        "123",

        {
          name:
            "Buyer",

          email:
            "buyer@example.com",

          paymentReference:
            "ref999",

          receiptLines:
            lines,

          fulfilment:
            order()
        },

        49950,

        "ZAR",

        "secretURL"
      );

    assert.match(
      mail("buyer"),

      /Paid ZAR 499.50/
    );

    assert.match(
      mail("owner"),

      /buyer@example.com/
    );

    assert.doesNotMatch(
      mail("buyer") +
      mail("owner"),

      /secretURL/
    );

    assert.match(
      mail("courier"),

      /Depot.*10 Main Street.*2 × XL.*500 g.*secretURL/s
    );

    assert.doesNotMatch(
      mail("courier"),

      /ref999|ZAR|buyer@example/
    );
  }
);
