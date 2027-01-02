/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   REVISION INVOICE DATA VALIDATION
   ========================================== */

type Row = Record<string, any>;

/* ==========================================
   NORMALISE INVOICE TEXT
   ========================================== */

function text(
  v: unknown,

  max = 180
) {
  if (typeof v !== "string") {
    throw Error(
      "Missing billing details"
    );
  }

  const s = v
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"');

  if (
    !s ||

    s.length > max ||

    !/^[\x20-\x7e\xa0-\xff]+$/.test(s)
  ) {
    throw Error(
      "Check billing details"
    );
  }

  return s;
}

/* ==========================================
   VALIDATE VAT NUMBER FORMAT
   ========================================== */

function vatId(
  v: unknown
) {
  const id = text(
    v,

    10
  );

  if (
    !/^4\d{9}$/.test(id)
  ) {
    throw Error(
      "Check VAT number"
    );
  }

  return "VAT " + id;
}

/* ==========================================
   GENERATE REVISION INVOICE INFORMATION
   ========================================== */

export function revisionInvoiceData(
  s: Row,

  c: Row,

  email: string,

  pages: number[],

  total: number
) {
  /* ========================================
     VALIDATE COMMERCIAL BASIS
     ======================================== */

  if (
    !Array.isArray(pages) ||

    !pages.length ||

    pages.length > 100 ||

    new Set(pages).size !== pages.length ||

    pages.some(
      n =>
        !Number.isInteger(n) ||
        n < 1 ||
        n > 100
    ) ||

    total !== 2500 * pages.length ||

    ![
      "non_vendor",
      "vat_inclusive_15"
    ].includes(s.taxMode)
  ) {
    throw Error(
      "Check invoice basis"
    );
  }

  const taxable =
    s.taxMode === "vat_inclusive_15";

  /* ========================================
     STOCKAI-PRO SUPPLIER INFORMATION
     ======================================== */

  const supplier = [
    text(s.legalName),

    text(
      s.address,

      320
    )
  ];

  if (s.registrationNumber) {
    supplier.push(
      "Reg. " +

      text(
        s.registrationNumber,

        50
      )
    );
  }

  if (taxable) {
    supplier.push(
      vatId(s.vatNumber)
    );
  } else if (s.vatNumber) {
    throw Error(
      "Check tax mode"
    );
  }

  /* ========================================
     CUSTOMER BILLING INFORMATION
     ======================================== */

  const customer = [
    text(
      c.billingName ||

      c.companyName ||

      c.contactName
    ),

    text(
      email,

      254
    )
  ];

  if (c.billingAddress) {
    customer.push(
      text(
        c.billingAddress,

        320
      )
    );
  }

  if (c.vatNumber) {
    customer.push(
      vatId(c.vatNumber)
    );
  }

  if (
    taxable &&

    c.vatRegistered === true &&

    !c.vatNumber
  ) {
    throw Error(
      "Check customer VAT"
    );
  }

  /* ========================================
     CALCULATE INVOICE TOTALS
     ======================================== */

  return {
    supplier,

    customer,

    total,

    vat:
      taxable

        ? Math.round(
            total * 15 / 115
          )

        : null,

    lines: [
      {
        label:
          "Website revision - " +

          pages.length +

          " page(s) at R25 each",

        amount:
          total
      }
    ]
  };
}
