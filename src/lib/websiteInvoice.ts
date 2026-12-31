import "server-only";

import {
  jsPDF
} from "jspdf";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  hash
} from "./previewAccess.mjs";

/* ==========================================
   STOCKAI-PRO
   WEBSITE PURCHASE INVOICE GENERATOR
   ========================================== */

export class InvoiceHold extends Error {}

/* ==========================================
   INVOICE VALIDATION
   ========================================== */

function requireValue(
  ok: unknown
): asserts ok {
  if (!ok) {
    throw new InvoiceHold(
      "Check billing details"
    );
  }
}

/* ==========================================
   NORMALISE PRINTABLE INVOICE INFORMATION
   ========================================== */

function text(
  value: unknown,
  max = 180
) {
  requireValue(
    typeof value === "string"
  );

  const s = value
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"');

  requireValue(
    s.length &&
    s.length <= max &&
    /^[\x20-\x7e\xa0-\xff]+$/.test(s)
  );

  return s;
}

/* ==========================================
   VALIDATE SOUTH AFRICAN VAT NUMBER FORMAT
   ========================================== */

function vatId(value: unknown) {
  const s = text(value, 10);

  requireValue(
    /^4\d{9}$/.test(s)
  );

  return s;
}

/* ==========================================
   INVOICE DATA STRUCTURE
   ========================================== */

type Line = {
  label: string;
  amount: number;
};

type Invoice = {
  number: string;
  issuedAt: number;
  paidAt: number;
  reference: string;
  supplier: string[];
  customer: string[];
  lines: Line[];
  total: number;
  vat: number | null;
};

/* ==========================================
   GENERATE PDF INVOICE
   ========================================== */

export function invoicePdf(
  invoice: Invoice
) {
  const pdf = new jsPDF({
    unit: "mm",
    format: "a4",
    compress: true
  });

  /* MONEY IS STORED IN CENTS */

  const money = (n: number) =>
    "R " + (n / 100).toFixed(2);

  const date = (n: number) =>
    new Intl.DateTimeFormat(
      "en-ZA",
      {
        timeZone:
          "Africa/Johannesburg",

        day:
          "2-digit",

        month:
          "short",

        year:
          "numeric"
      }
    ).format(n);

  /* ========================================
     PDF TEXT WRITER
     ======================================== */

  const write = (
    s: string,
    x: number,
    y: number,
    size = 10,
    bold = false,
    right = false
  ) => {
    pdf
      .setFont(
        "helvetica",
        bold ? "bold" : "normal"
      )
      .setFontSize(size);

    pdf.text(
      s,
      x,
      y,
      {
        align:
          right ? "right" : "left"
      }
    );
  };

  let y = 0;

  /* ========================================
     STOCKAI-PRO INVOICE HEADER
     ======================================== */

  function header() {
    pdf
      .setFillColor("#101830")
      .rect(
        0,
        0,
        210,
        32,
        "F"
      );

    pdf.setTextColor("#67e8f9");

    write(
      "StockAI-Pro",
      16,
      15,
      18,
      true
    );

    write(
      invoice.vat === null
        ? "INVOICE"
        : "TAX INVOICE",
      194,
      15,
      15,
      true,
      true
    );

    pdf.setTextColor("#ffffff");

    write(
      "WEBSITE DEVELOPMENT",
      16,
      25,
      9
    );

    write(
      invoice.number,
      194,
      25,
      10,
      true,
      true
    );

    pdf.setTextColor("#15243b");

    write(
      "Issued  " + date(invoice.issuedAt),
      16,
      42
    );

    write(
      "Paid  " + date(invoice.paidAt),
      194,
      42,
      10,
      true,
      true
    );

    y = 52;
  }

  /* ========================================
     INVOICE TABLE HEADER
     ======================================== */

  function table() {
    pdf
      .setFillColor("#e0f2fe")
      .rect(
        16,
        y,
        178,
        10,
        "F"
      );

    write(
      "Description",
      19,
      y + 7,
      10,
      true
    );

    write(
      invoice.vat === null
        ? "Amount"
        : "Amount incl. VAT",
      191,
      y + 7,
      10,
      true,
      true
    );

    y += 17;
  }

  /* ========================================
     AUTOMATIC TEXT WRAPPING
     ======================================== */

  function wrap(
    s: string,
    width: number
  ): string[] {
    pdf
      .setFont("helvetica", "normal")
      .setFontSize(10);

    return pdf.splitTextToSize(
      s,
      width
    );
  }

  header();

  /* ========================================
     SUPPLIER AND CUSTOMER INFORMATION
     ======================================== */

  write(
    "FROM",
    16,
    y,
    9,
    true
  );

  write(
    "BILL TO",
    108,
    y,
    9,
    true
  );

  const parties = [
    invoice.supplier,
    invoice.customer
  ].map(
    (party, i) => {
      const lines = party.flatMap(
        (s) => wrap(s, 84)
      );

      lines.forEach(
        (s, j) =>
          write(
            s,
            i ? 108 : 16,
            y + 7 + j * 5
          )
      );

      return lines.length;
    }
  );

  y += Math.max(...parties) * 5 + 13;

  requireValue(y < 220);

  table();

  /* ========================================
     ITEMISED WEBSITE DEVELOPMENT CHARGES
     ======================================== */

  for (const line of invoice.lines) {
    const parts = wrap(
      line.label,
      121
    );

    /* AUTOMATIC PAGE BREAK */

    if (
      y + parts.length * 5 > 267
    ) {
      pdf.addPage();

      header();

      table();
    }

    parts.forEach(
      (s, i) =>
        write(
          s,
          19,
          y + i * 5
        )
    );

    write(
      money(line.amount),
      191,
      y,
      10,
      false,
      true
    );

    y += parts.length * 5 + 4;
  }

  /* ========================================
     PREPARE TOTALS SECTION
     ======================================== */

  if (y > 204) {
    pdf.addPage();

    header();
  }

  pdf
    .setDrawColor("#94a3b8")
    .line(
      16,
      y,
      194,
      y
    );

  y += 9;

  function total(
    label: string,
    amount: number,
    bold = false
  ) {
    write(
      label,
      16,
      y,
      11,
      bold
    );

    write(
      money(amount),
      194,
      y,
      11,
      bold,
      true
    );

    y += 8;
  }

  /* ========================================
     VAT AND PAYMENT TOTALS
     ======================================== */

  if (invoice.vat !== null) {
    total(
      "Subtotal excluding VAT",
      invoice.total - invoice.vat
    );

    total(
      "VAT (15%)",
      invoice.vat
    );
  } else {
    write(
      "Supplier is not VAT registered. No VAT charged.",
      16,
      y
    );

    y += 8;
  }

  total(
    "Total paid (ZAR)",
    invoice.total,
    true
  );

  total(
    "Balance due",
    0,
    true
  );

  /* ========================================
     PAYMENT CONFIRMATION REFERENCE
     ======================================== */

  write(
    "Paystack payment reference",
    16,
    y + 3,
    9,
    true
  );

  wrap(
    invoice.reference,
    174
  ).forEach(
    (s, i) =>
      write(
        s,
        16,
        y + 10 + i * 5
      )
  );

  /* ========================================
     AUTOMATIC PAGE NUMBERING
     ======================================== */

  const count = pdf.getNumberOfPages();

  for (let i = 1; i <= count; i++) {
    pdf.setPage(i);

    write(
      "StockAI-Pro   /   Paid website invoice",
      16,
      285,
      9
    );

    write(
      i + " / " + count,
      194,
      285,
      9,
      false,
      true
    );
  }

  /* ========================================
     RETURN PDF ATTACHMENT
     ======================================== */

  const bytes = Buffer.from(
    pdf.output("arraybuffer")
  );

  requireValue(
    bytes.length < 800000
  );

  return bytes;
}

/* ==========================================
   ISSUE VERIFIED CUSTOMER WEBSITE INVOICE
   ========================================== */

export async function issueWebsiteInvoice(
  db: Firestore,
  id: string
) {
  requireValue(
    /^[a-f0-9]{64}$/.test(id)
  );

  const ref = db.doc(
    "coreWebsiteHandovers/" + id
  );

  const invoiceRef = db.doc(
    "coreWebsiteInvoices/" + id
  );

  const counter = db.doc(
    "coreServiceState/websiteInvoiceSequence"
  );

  return db.runTransaction(
    async (tx) => {
      const handover = await tx.get(ref);

      const o =
        handover.get("order");

      /* ====================================
         VALIDATE HANDOVER IDENTITY
         ==================================== */

      requireValue(
        o &&

        o.reviewId === id &&

        o.owner &&

        /^brief-[a-f0-9]{64}$/.test(o.job) &&

        o.owner !==
          process.env.CORE_TEST_CUSTOMER_UID &&

        o.project ===
          "project-" +
          hash(
            JSON.stringify([
              o.owner,
              o.job,
              "live"
            ])
          ) &&

        id === hash(
          JSON.stringify([
            "live",
            o.owner,
            o.project,
            o.job,
            o.receipt
          ])
        )
      );

      /* ====================================
         LOAD CUSTOMER AND BILLING RECORDS
         ==================================== */

      const [
        prior,
        sequence,
        settings,
        profile,
        agreement,
        payment,
        purchase
      ] = await tx.getAll(
        invoiceRef,

        counter,

        db.doc(
          "settings/websiteBilling"
        ),

        db.doc(
          "customers/" + o.owner
        ),

        db.doc(
          "coreAgreements/" + o.job
        ),

        db.doc(
          "coreWebsitePayments/" + o.job
        ),

        db.doc(
          "appBuilderPurchases/" + o.project
        )
      );

      const a = agreement.data();

      const p = payment.data();

      const s = settings.data();

      const c = profile.data();

      const t = a?.terms;

      /* ====================================
         VALIDATE ACCEPTED COMMERCIAL TERMS
         ==================================== */

      requireValue(
        a &&

        p &&

        t &&

        o.currency === "ZAR" &&

        t.currency === "ZAR" &&

        t.engine === "website" &&

        t.mode === "live" &&

        t.id === o.job &&

        a.owner === o.owner &&

        a.approval?.reviewId === id &&

        a.approval.receipt === o.receipt &&

        a.paymentStatus === "verified" &&

        a.paymentReference ===
          o.paymentReference &&

        a.digest === o.paymentDigest &&

        a.receipt?.project === o.project &&

        a.receipt.price === o.amount &&

        t.price === o.amount &&

        p.state === "verified" &&

        p.mode === "live" &&

        p.id === o.job &&

        p.uid === o.owner &&

        p.project === o.project &&

        p.email === o.email &&

        p.reference === o.paymentReference &&

        p.digest === o.paymentDigest &&

        p.amount === o.amount &&

        Number.isSafeInteger(o.amount) &&

        o.amount > 0 &&

        purchase.get("status") === "paid" &&

        purchase.get("mode") === "live" &&

        purchase.get("ownerUid") === o.owner &&

        purchase.get("reviewId") === id &&

        purchase.get("amount") === o.amount &&

        purchase.get("digest") ===
          o.paymentDigest &&

        purchase.get("paymentReference") ===
          o.paymentReference
      );

      /* ====================================
         PREVENT DUPLICATE INVOICE GENERATION
         ==================================== */

      if (prior.exists) {
        requireValue(
          prior.get("paymentReference") ===
            o.paymentReference &&

          prior.get("owner") === o.owner &&

          prior.get("total") === o.amount &&

          handover.get("invoice.number") ===
            prior.get("number")
        );

        return "existing" as const;
      }

      /* ====================================
         VERIFY BILLING CONFIGURATION
         ==================================== */

      requireValue(
        handover.get("invoice.state") ===
          "pending" &&

        handover.get("state") ===
          "queued" &&

        s &&

        c &&

        [
          "non_vendor",
          "vat_inclusive_15"
        ].includes(s.taxMode)
      );

      const taxable =
        s.taxMode === "vat_inclusive_15";

      /* ====================================
         STOCKAI-PRO SUPPLIER INFORMATION
         ==================================== */

      const supplier = [
        text(s.legalName),

        text(s.address, 320)
      ];

      if (s.registrationNumber) {
        supplier.push(
          "Reg. " +
          text(s.registrationNumber, 50)
        );
      }

      if (taxable) {
        supplier.push(
          "VAT " + vatId(s.vatNumber)
        );
      } else {
        requireValue(!s.vatNumber);
      }

      /* ====================================
         CUSTOMER BILLING INFORMATION
         ==================================== */

      const customer = [
        text(
          c.billingName ||
          c.companyName ||
          c.contactName
        ),

        text(o.email, 254)
      ];

      if (c.billingAddress) {
        customer.push(
          text(c.billingAddress, 320)
        );
      }

      if (c.vatNumber) {
        customer.push(
          "VAT " + vatId(c.vatNumber)
        );
      }

      /* FULL TAX INVOICE INFORMATION */

      if (
        taxable &&
        o.amount > 500000
      ) {
        requireValue(
          c.billingAddress &&
          (
            c.vatNumber ||
            c.vatRegistered === false
          )
        );
      }

      if (
        taxable &&
        c.vatRegistered === true
      ) {
        requireValue(c.vatNumber);
      }

      /* ====================================
         RECONSTRUCT ACCEPTED QUOTATION
         ==================================== */

      requireValue(
        Array.isArray(t.lines) &&

        t.lines.length > 0 &&

        t.lines.length <= 250
      );

      const lines: Line[] = t.lines.map(
        (row: {
          label: string;
          price: number;
        }) => {
          requireValue(
            Number.isSafeInteger(row.price) &&
            row.price >= 0
          );

          return {
            label:
              text(row.label, 240),

            amount:
              row.price
          };
        }
      );

      /* ====================================
         INCLUDE APPROVED ADDITIONAL FEES
         ==================================== */

      const fee = t.rights?.fee;

      requireValue(
        Number.isSafeInteger(fee) &&

        fee >= 0 &&

        Number.isSafeInteger(t.adjustment)
      );

      if (fee) {
        lines.push({
          label:
            "Website rights fee",

          amount:
            fee
        });
      }

      if (t.adjustment) {
        lines.push({
          label:
            "Agreed price adjustment",

          amount:
            t.adjustment
        });
      }

      /* ====================================
         RECONCILE INVOICE AGAINST PAYMENT
         ==================================== */

      requireValue(
        lines.reduce(
          (sum, line) =>
            sum + BigInt(line.amount),

          BigInt(0)
        ) === BigInt(o.amount)
      );

      /* ====================================
         ALLOCATE UNIQUE INVOICE NUMBER
         ==================================== */

      const last = sequence.exists
        ? sequence.get("last")
        : 0;

      requireValue(
        Number.isSafeInteger(last) &&

        last >= 0 &&

        Number.isSafeInteger(last + 1)
      );

      const number =
        "WEB-" +
        String(last + 1).padStart(8, "0");

      const issuedAt = Date.now();

      const paidAt =
        p.verifiedAt?.toMillis?.() ??
        p.verifiedAt;

      requireValue(
        Number.isFinite(paidAt) &&

        paidAt > 0 &&

        paidAt <= issuedAt
      );

      /* ====================================
         CALCULATE VAT INCLUDED IN PAYMENT
         ==================================== */

      const vat = taxable
        ? Number(
            (
              BigInt(o.amount) *
              BigInt(15) +
              BigInt(57)
            ) / BigInt(115)
          )
        : null;

      /* ====================================
         GENERATE VERIFIED PDF INVOICE
         ==================================== */

      const invoice = {
        number,

        issuedAt,

        paidAt,

        reference:
          text(p.reference, 150),

        supplier,

        customer,

        lines,

        total:
          o.amount,

        vat
      };

      const pdf = invoicePdf(invoice);

      const filename =
        number + ".pdf";

      // Stage the charge alongside the invoice.
      // Only the finance review process may
      // approve tax and choose when income
      // is recognised.

      const eventId =
        "website-" + hash(p.reference);

      const event = db.doc(
        "financeBooks/stockai/verifiedEvents/" +
        eventId
      );

      requireValue(
        !(await tx.get(event)).exists
      );

      tx.create(event, {
        provider:
          "paystack",

        reference:
          p.reference,

        kind:
          "charge",

        product:
          "website",

        mode:
          "live",

        status:
          "success",

        currency:
          "ZAR",

        verified:
          true,

        cents:
          o.amount,

        vatCents:
          vat ?? 0,

        taxMode:
          s.taxMode,

        taxReviewed:
          false,

        reviewStatus:
          "pending",

        at:
          paidAt,

        invoiceNumber:
          number,

        invoicePath:
          invoiceRef.path,

        agreementId:
          o.job
      });

      /* ====================================
         SAVE SEQUENTIAL INVOICE COUNTER
         ==================================== */

      tx.set(
        counter,
        {
          last:
            last + 1,

          updated:
            issuedAt
        }
      );

      /* ====================================
         STORE PERMANENT CUSTOMER INVOICE
         ==================================== */

      tx.create(
        invoiceRef,
        {
          ...invoice,

          filename,

          pdf,

          currency:
            "ZAR",

          owner:
            o.owner,

          reviewId:
            id,

          project:
            o.project,

          paymentReference:
            p.reference,

          financeEventId:
            eventId,

          taxMode:
            s.taxMode
        }
      );

      /* ====================================
         MARK EMAIL ATTACHMENT AS READY
         ==================================== */

      tx.update(
        ref,
        {
          invoice: {
            state:
              "ready",

            number,

            filename,

            path:
              invoiceRef.path,

            issuedAt
          },

          updated:
            issuedAt
        }
      );

      return "issued" as const;
    }
  );
}
