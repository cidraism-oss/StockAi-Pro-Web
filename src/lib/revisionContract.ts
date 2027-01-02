export type RevisionBrief = {
  pages: number[];
  note: string;
};

export function revisionBrief(
  input: unknown
): RevisionBrief {
  const {
    pages,
    note
  } = (input ?? {}) as Partial<RevisionBrief>;

  if (
    !Array.isArray(pages) ||
    !pages.length ||
    pages.length > 100 ||
    typeof note !== "string" ||
    !note.trim() ||
    note.length > 600
  ) {
    throw Error(
      "Invalid revision brief"
    );
  }

  const copy = [...pages];

  if (
    new Set(copy).size !== copy.length ||
    copy.some(
      n =>
        !Number.isInteger(n) ||
        n < 1 ||
        n > 100
    )
  ) {
    throw Error(
      "Invalid revision pages"
    );
  }

  return {
    pages: copy,
    note
  };
}
