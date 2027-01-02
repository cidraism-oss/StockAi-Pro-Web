/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   LIVE WEBSITE REVISION QUOTATIONS
   ========================================== */

export function liveQuote(
  count: number,
  pages: unknown,
  note: unknown
) {
  /* ========================================
     VALIDATE APPROVED WEBSITE PAGES
     ======================================== */

  if (
    !Number.isSafeInteger(count) ||

    count < 1 ||

    count > 100 ||

    !Array.isArray(pages) ||

    !pages.length ||

    pages.length > count ||

    new Set(pages).size !== pages.length ||

    pages.some(
      p =>
        !Number.isSafeInteger(p) ||
        p < 1 ||
        p > count
    )
  ) {
    throw Error(
      "Select distinct approved pages."
    );
  }

  /* ========================================
     VALIDATE CUSTOMER INSTRUCTIONS
     ======================================== */

  if (
    typeof note !== "string" ||

    !note.trim() ||

    note.length > 600
  ) {
    throw Error(
      "Describe your changes in 1–600 characters."
    );
  }

  /* ========================================
     CALCULATE REVISION COST
     ======================================== */

  return {
    pages:
      [...pages].sort(
        (a, b) => a - b
      ) as number[],

    note:
      note.trim(),

    currency:
      "ZAR",

    unitCents:
      2500,

    totalCents:
      2500 * pages.length
  };
}

/* ==========================================
   REVISION REQUEST STATE MANAGEMENT
   ========================================== */

export function transition(
  state: string,
  action: string,
  match: boolean
) {
  if (!match) {
    throw Error(
      "Refresh the quote."
    );
  }

  /* CREATE OR RECOGNISE AN EXISTING REQUEST */

  if (
    action === "submit" &&

    (
      state === "empty" ||
      state === "requested"
    )
  ) {
    return "requested";
  }

  /* CANCEL AN UNPAID REQUEST */

  if (
    action === "cancel" &&

    (
      state === "requested" ||
      state === "cancelled"
    )
  ) {
    return "cancelled";
  }

  throw Error(
    "Request cannot be changed."
  );
}
