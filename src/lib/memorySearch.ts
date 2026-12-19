export type Note = {
  seq: number;

  at: number;

  kind: string;

  text: string;
};

const ignore = new Set(
  "a an the and or is are was were do does did what when how where who my our we i me you can could please tell about of to in on for with"
    .split(" ")
);

function words(
  s: string
) {
  return (
    s
      .normalize("NFKC")
      .toLowerCase()
      .match(
        /[\p{L}\p{N}]+/gu
      ) ?? []
  );
}

export function rankNotes(
  notes: Note[],
  question: string
) {
  const all =
    words(question);

  const keys =
    new Set(
      all.filter(
        w => !ignore.has(w)
      )
    );

  if (!keys.size) {
    return [];
  }

  const phrase =
    [...keys].join(" ");

  const matches = [];

  for (const note of notes) {
    const tokens =
      words(note.text);

    const hits =
      new Set(
        tokens.filter(
          t => keys.has(t)
        )
      );

    if (!hits.size) {
      continue;
    }

    const exact = (
      " " +
      tokens.join(" ") +
      " "
    ).includes(
      " " +
      phrase +
      " "
    );

    const score =
      hits.size * 10 +
      (exact ? 5 : 0);

    const first =
      [
        ...note.text.matchAll(
          /[\p{L}\p{N}]+/gu
        )
      ].find(
        m =>
          keys.has(
            m[0]
              .normalize("NFKC")
              .toLowerCase()
          )
      )?.index ?? 0;

    const start =
      Math.max(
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

  return matches
    .sort(
      (a, b) =>
        b.score - a.score ||

        b.note.seq - a.note.seq
    )
    .slice(0, 5);
}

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
  let cursor = before;

  let count = 0;

  let best = previous;

  for (
    let i = 0;
    i < 5;
    i++
  ) {
    const page =
      await read(cursor);

    if (
      !Number.isSafeInteger(
        page.next
      ) ||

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

    const unique =
      new Map(
        [
          ...best.map(
            h => h.note
          ),

          ...page.rows
        ].map(
          n => [
            n.seq,
            n
          ]
        )
      );

    best =
      rankNotes(
        [...unique.values()],
        query
      );

    count +=
      page.rows.length;

    cursor =
      page.next;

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
