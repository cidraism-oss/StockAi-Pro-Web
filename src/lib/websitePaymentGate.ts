import "server-only";

import type {
  Firestore,
  Transaction,
  DocumentData
} from "firebase-admin/firestore";

import {
  hash
} from "./previewAccess.mjs";

import {
  Blocked
} from "./uploadShield";

import {
  checkWebsiteCheckout
} from "./websiteCheckoutReadiness";

/* ==========================================
   STOCKAI-PRO WEBSITE PAYMENT VALIDATION
   ========================================== */

function printable(
  v: unknown,
  n: number
) {
  if (typeof v !== "string") {
    return false;
  }

  const s = v
    .trim()
    .replace(/\s+/g, " ")
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"');

  return (
    s.length > 0 &&
    s.length <= n &&
    /^[\x20-\x7e\xa0-\xff]+$/.test(s)
  );
}

const vat = (v: unknown) =>
  typeof v === "string" &&
  /^4\d{9}$/.test(v.trim());

/* ==========================================
   VALIDATE THE EXACT APPROVED PURCHASE
   ========================================== */

export async function paymentGate(
  db: Firestore,
  tx: Transaction,
  uid: string,
  email: string,
  id: string,
  g: DocumentData,
  price: unknown,
  version: unknown
) {
  const t = g.terms;
  const r = g.receipt;
  const a = g.approval;

  const mode =
    process.env.CORE_TEST_CUSTOMER_UID === uid
      ? "test"
      : "live";

  /* Validate commercial agreement. */

  if (
    process.env.CORE_WEBSITE_CHECKOUT !== mode ||
    g.owner !== uid ||
    t?.mode !== mode ||
    t.id !== id ||
    r?.id !== id ||
    t.price !== price ||
    t.version !== version ||
    g.paymentStatus !== (
      mode === "live"
        ? "unverified"
        : "test_only"
    )
  ) {
    throw new Blocked(
      "Refresh your quote and check payment status.",
      409
    );
  }

  if (mode === "test") {
    return;
  }

  /* ========================================
     VALIDATE PERMANENT WEBSITE APPROVAL
     ======================================== */

  const project =
    "project-" +
    hash(
      JSON.stringify([
        uid,
        id,
        "live"
      ])
    );

  if (
    !a ||
    t.engine !== "website" ||
    r.project !== project ||
    a.digest !== g.digest ||

    !Number.isSafeInteger(a.version) ||
    a.version < 1 ||
    a.version !== t.version ||
    a.version !== r.version ||

    !Number.isSafeInteger(a.round) ||
    a.round < 0 ||
    a.round > 4 ||

    !Number.isSafeInteger(a.approvedAt) ||
    a.approvedAt <= 0 ||

    !Number.isSafeInteger(r.acceptedAt) ||
    a.approvedAt > r.acceptedAt ||

    typeof a.receipt !== "string" ||

    !/^package-v1-[a-f0-9]{64}$/.test(
      a.receipt
    ) ||

    a.reviewId !==
      hash(
        JSON.stringify([
          "live",
          uid,
          project,
          id,
          a.receipt
        ])
      )
  ) {
    throw new Blocked(
      "Website approval missing or outdated.",
      409
    );
  }

  /* ========================================
     RETRIEVE REVIEW AND BILLING RECORDS
     ======================================== */

  const [
    review,
    supplier,
    customer
  ] = await tx.getAll(
    db.doc(
      "coreWebsiteReviews/" + a.reviewId
    ),

    db.doc(
      "settings/websiteBilling"
    ),

    db.doc(
      "customers/" + uid
    )
  );

  const v = review.data();
  const s = supplier.data();
  const c = customer.data();

  /* Validate the actual approved preview. */

  if (
    !v ||
    v.state !== "approved" ||
    v.owner !== uid ||
    v.mode !== "live" ||
    v.project !== project ||
    v.job !== id ||
    v.receipt !== a.receipt ||
    v.previewDigest !== a.digest ||
    v.previewVersion !== a.version ||
    v.approvedRound !== a.round ||
    v.createdAt !== a.approvedAt
  ) {
    throw new Blocked(
      "Website approval could not be confirmed.",
      409
    );
  }

  /* ========================================
     VALIDATE STOCKAI-PRO INVOICE SETTINGS
     ======================================== */

  const taxable =
    s?.taxMode === "vat_inclusive_15";

  const full =
    taxable && t.price > 500000;

  if (
    !s ||

    (
      !taxable &&
      s.taxMode !== "non_vendor"
    ) ||

    !printable(s.legalName, 180) ||

    !printable(s.address, 320) ||

    (
      s.registrationNumber &&
      !printable(s.registrationNumber, 50)
    ) ||

    (
      taxable
        ? !vat(s.vatNumber)
        : !!s.vatNumber
    )
  ) {
    throw new Blocked(
      "Website invoicing unavailable. Contact support.",
      503
    );
  }

  /* ========================================
     VALIDATE CUSTOMER BILLING INFORMATION
     ======================================== */

  if (!printable(email, 254)) {
    throw new Blocked(
      "Check your account email.",
      409
    );
  }

  if (
    !c ||

    !printable(
      c.billingName ||
      c.companyName ||
      c.contactName,
      180
    ) ||

    (
      (full || c.billingAddress) &&
      !printable(c.billingAddress, 320)
    ) ||

    (
      (
        c.vatNumber ||
        (
          taxable &&
          c.vatRegistered === true
        )
      ) &&
      !vat(c.vatNumber)
    ) ||

    (
      full &&
      !c.vatNumber &&
      c.vatRegistered !== false
    )
  ) {
    throw new Blocked(
      "Complete and save your website invoice details first.",
      409
    );
  }

  /* ========================================
     VERIFY PRODUCTION BUILD READINESS
     ======================================== */

  await checkWebsiteCheckout(
    db,
    tx,
    {
      job: id,
      owner: uid,
      project,
      receipt: a.receipt,
      digest: a.digest,
      domain: t.domain,
      registration: t.registration,
      round: a.round
    }
  );
}
