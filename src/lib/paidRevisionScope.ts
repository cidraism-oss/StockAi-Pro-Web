/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   PAID REVISION SCOPE MANAGEMENT
   ========================================== */

type Entry = {
  path: string;

  digest: string;
};

/* ==========================================
   IDENTIFY AFFECTED WEBSITE FILES
   ========================================== */

export function paidScope(
  pages: number[],

  note: string,

  entries: Entry[]
) {
  /* ========================================
     VERIFY CUSTOMER REVISION SCOPE
     ======================================== */

  if (
    !Array.isArray(pages) ||

    !pages.length ||

    new Set(pages).size !== pages.length ||

    pages.some(
      n =>
        !Number.isInteger(n) ||

        n < 1 ||

        n > 100
    ) ||

    typeof note !== "string" ||

    !note.trim() ||

    note.length > 600
  ) {
    throw Error(
      "Invalid scope"
    );
  }

  /* ========================================
     IDENTIFY POTENTIAL SHARED CHANGES
     ======================================== */

  if (
    /\b(global|sitewide|site-wide|all pages|every page|translation[s]?|languages?|theme|navigation|header|footer|checkout|payments?|login|permissions?|database|api)\b/i.test(
      note
    )
  ) {
    return {
      state:
        "review",

      reason:
        "shared_change",

      targets:
        []
    };
  }

  const targets = [];

  /* ========================================
     MAP APPROVED PAGE NUMBERS TO FILES
     ======================================== */

  for (const page of pages) {
    const path =
      page === 1

        ? "src/app/page.tsx"

        : "src/app/page-" +
          page +
          "/page.tsx";

    const found =
      entries.filter(
        e => e.path === path
      );

    /* ======================================
       REQUIRE EXACT SOURCE FILE IDENTITY
       ====================================== */

    if (
      found.length !== 1 ||

      !/^[a-f0-9]{64}$/.test(
        found[0].digest
      )
    ) {
      return {
        state:
          "review",

        reason:
          "unmapped_page",

        targets:
          []
      };
    }

    targets.push({
      page,

      path,

      digest:
        found[0].digest
    });
  }

  /* ========================================
     RETURN VALIDATED DEVELOPMENT TARGETS
     ======================================== */

  return {
    state:
      "scoped",

    reason:
      "page_files_identified",

    targets
  };
}
