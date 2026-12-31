/* ==========================================
   STOCKAI-CORE INTELLIGENT MEMORY SEARCH
   ========================================== */

export type Note = {
  seq: number;
  at: number;
  kind: string;
  text: string;
};

/* COMMON LOW-VALUE SEARCH WORDS */

const ignore = new Set(
  "a an the and or is are was were do does did what when how where who my our we i me you can could please tell about of to in on for with"
    .split(" ")
);

/* NORMALISE SEARCH CONTENT */

function words(
  s: string
) {
  return (
    s
      .normalize("NFKC")
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []
  );
}

/* ==========================================
   RANK MEMORY RESULTS
   ========================================== */

export function rankNotes(
  notes: Note[],
  question: string
) {
  const all =
    words(question);

  const keys = new Set(
    all.filter(
      w => !ignore.has(w)
    )
  );

  if (!keys.size) {
    return [];
  }

  const phrase =
    " " + all.join(" ") + " ";

  const short =
    " " + [...keys].join(" ") + " ";

  const matches = [];

  for (const note of notes) {
    const tokens =
      words(note.text);

    const hits = new Set(
      tokens.filter(
        t => keys.has(t)
      )
    );

    if (!hits.size) {
      continue;
    }

    /* SCORE EXACT AND PARTIAL PHRASES */

    const line =
      " " + tokens.join(" ") + " ";

    const score =
      hits.size * 10 +

      (
        line.includes(phrase)
          ? 6
          : line.includes(short)
            ? 5
            : 0
      );

    /* LOCATE FIRST RELEVANT MATCH */

    let first = 0;

    for (
      const m of note.text.matchAll(
        /[\p{L}\p{N}]+/gu
      )
    ) {
      if (
        keys.has(
          m[0]
            .normalize("NFKC")
            .toLowerCase()
        )
      ) {
        first = m.index ?? 0;
        break;
      }
    }

    /* EXTRACT RELEVANT MEMORY EXCERPT */

    const start = Math.max(
      0,

      Math.min(
        first - 80,
        note.text.length - 360
      )
    );

    const excerpt =
      (start ? "…" : "") +

      note.text.slice(
        start,
        start + 360
      ) +

      (
        start + 360 < note.text.length
          ? "…"
          : ""
      );

    matches.push({
      note,
      score,
      excerpt
    });
  }

  /* RETURN FIVE HIGHEST RANKED RESULTS */

  return matches
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.note.seq - a.note.seq
    )
    .slice(0, 5);
}

/* ==========================================
   CONTROLLED HISTORICAL MEMORY SEARCH
   ========================================== */

export async function scanNotes(
  query: string,

  before: number,

  read: (
    cursor: number
  ) => Promise<{
    rows: Note[];
    next: number;
  }>,

  previous:
    ReturnType<typeof rankNotes> = []
) {
  if (
    !Number.isSafeInteger(before) ||
    before < 0
  ) {
    throw Error(
      "Invalid history cursor."
    );
  }

  let cursor = before;
  let count = 0;
  let best = previous;

  /* LIMIT DATABASE READS PER SEARCH */

  for (let i = 0; i < 5; i++) {
    const page =
      await read(cursor);

    if (
      !Number.isSafeInteger(page.next) ||

      page.next < 0 ||

      (
        cursor &&
        page.next >= cursor
      )
    ) {
      throw Error(
        "Invalid history cursor."
      );
    }

    /* PREVENT DUPLICATE MEMORY RESULTS */

    const unique = new Map(
      [
        ...best.map(h => h.note),
        ...page.rows
      ].map(
        n => [
          n.seq,
          n
        ]
      )
    );

    best = rankNotes(
      [...unique.values()],
      query
    );

    count += page.rows.length;

    cursor = page.next;

    if (!cursor) {
      break;
    }
  }

  return {
    best,
    count,
    cursor
  };
}
