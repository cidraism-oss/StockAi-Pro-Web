type Entry = {
  path: string;

  digest: string;
};

export function paidScope(
  pages: number[],

  note: string,

  entries: Entry[]
) {
  if (
    !Array.isArray(pages) ||

    !pages.length ||

    pages.length > 100 ||

    new Set(pages).size !==
      pages.length ||

    [...pages].some(
      n =>
        !Number.isInteger(n) ||

        n < 1 ||

        n > 100
    ) ||

    typeof note !== "string" ||

    !note.trim() ||

    note.length > 600 ||

    !Array.isArray(entries)
  ) {
    throw Error(
      "Invalid scope"
    );
  }

  const normalized = note
    .normalize("NFKC")
    .replace(
      /[-_]+/g,

      " "
    );

  if (
    /\b(global|sitewide|site wide|all pages|every page|translations?|languages?|themes?|navigation|headers?|footers?|checkout|payments?|login|sign in|permissions?|databases?|apis?|shared|auth|scripts?|secrets?|credentials?)\b/i.test(
      normalized
    )
  ) {
    return {
      state: "review",

      reason: "shared_change",

      targets: []
    };
  }

  const targets: (
    Entry & {
      page: number;
    }
  )[] = [];

  for (const page of pages) {
    const path =
      page === 1

        ? "src/app/page.tsx"

        : `src/app/page-${page}/page.tsx`;

    const found =
      entries.filter(
        e =>
          e?.path === path
      );

    if (
      found.length !== 1 ||

      typeof found[0].digest !==
        "string" ||

      !/^[a-f0-9]{64}$/.test(
        found[0].digest
      )
    ) {
      return {
        state: "review",

        reason: "unmapped_page",

        targets: []
      };
    }

    targets.push({
      page,

      path,

      digest:
        found[0].digest
    });
  }

  return {
    state: "scoped",

    reason:
      "page_files_identified",

    targets
  };
}
