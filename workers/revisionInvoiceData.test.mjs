import test from "node:test";

import assert from "node:assert/strict";

import {
  revisionInvoiceData
} from "../src/lib/revisionInvoiceData.ts";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   REVISION INVOICE REGRESSION TESTS
   ========================================== */

/* ==========================================
   SAMPLE SUPPLIER INFORMATION
   ========================================== */

const s = {
  legalName:
    "Demo",

  address:
    "Demo address",

  taxMode:
    "non_vendor"
};

/* ==========================================
   SAMPLE CUSTOMER INFORMATION
   ========================================== */

const c = {
  billingName:
    "Customer"
};

/* ==========================================
   GENERATE TEST INVOICE
   ========================================== */

const invoice = (
  seller = s,

  pages = [
    1,
    3
  ],

  total = 5000
) =>
  revisionInvoiceData(
    seller,

    c,

    "buyer@example.org",

    pages,

    total
  );

/* ==========================================
   TEST INVOICE AND VAT CALCULATIONS
   ========================================== */

test(
  "Revision totals and inclusive VAT use cents",

  () => {
    /* NON-VAT CONFIGURATION */

    assert.equal(
      invoice().vat,

      null
    );

    /* VAT-INCLUSIVE CONFIGURATION */

    const data = invoice({
      ...s,

      taxMode:
        "vat_inclusive_15",

      vatNumber:
        "4123456789"
    });

    /* R50 INCLUDING VAT */

    assert.equal(
      data.vat,

      652
    );

    /* LINE TOTAL RECONCILIATION */

    assert.equal(
      data.lines[0].amount,

      data.total
    );
  }
);

/* ==========================================
   TEST INCORRECT INVOICE INFORMATION
   ========================================== */

test(
  "Reject duplicate pages, mismatched prices and incomplete supplier records",

  () => {
    /* DUPLICATE PAGE SELECTION */

    assert.throws(
      () =>
        invoice(
          s,

          [1, 1]
        )
    );

    /* INCORRECT PRICE */

    assert.throws(
      () =>
        invoice(
          s,

          [1],

          5000
        )
    );

    /* MISSING SUPPLIER ADDRESS */

    assert.throws(
      () =>
        invoice({
          ...s,

          address:
            ""
        })
    );

    /* MISSING VAT NUMBER */

    assert.throws(
      () =>
        invoice({
          ...s,

          taxMode:
            "vat_inclusive_15"
        })
    );
  }
);
