/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   WEBSITE REVISION PAGE VALIDATION
   ========================================== */

export function revisionPages(
  text: string
) {
  const pages = text
    .split(",")
    .map(s => {
      const value = s.trim();

      if (
        !/^(?:[1-9]\d?|100)$/.test(value)
      ) {
        throw Error(
          "Use page numbers from 1 to 100, separated by commas."
        );
      }

      return Number(value);
    });

  /* ========================================
     PREVENT DUPLICATE PAGE CHARGES
     ======================================== */

  if (
    new Set(pages).size !== pages.length
  ) {
    throw Error(
      "List each page only once."
    );
  }

  return pages.sort(
    (a, b) => a - b
  );
}

/* ==========================================
   VERIFY SERVER-GENERATED ESTIMATE
   ========================================== */

export function estimateLabel(
  data: unknown,
  project: string,
  pages: number[]
) {
  const d = data as Record<
    string,
    unknown
  >;

  if (
    !project ||

    !pages.length ||

    d?.project !== project ||

    d.estimateOnly !== true ||

    d.currency !== "ZAR" ||

    d.unitCents !== 2500 ||

    d.totalCents !==
      2500 * pages.length ||

    JSON.stringify(d.pages) !==
      JSON.stringify(pages)
  ) {
    throw Error(
      "Estimate changed. Please retry."
    );
  }

  return (
    "Estimated total R" +

    (d.totalCents / 100).toFixed(2) +

    ". No payment or changes made."
  );
}
