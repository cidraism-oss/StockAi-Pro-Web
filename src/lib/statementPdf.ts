export function parseLines(
  lines: string[],
  balance: boolean
) {
  const rows = [
    "date,reference,amount"
  ];

  const skipped: string[] = [];

  for (const line of lines) {
    const bits = line
      .trim()
      .split(/\s+/);

    const raw = bits.shift() ?? "";

    const date = raw.replace(
      /^(\d{2})[/-](\d{2})[/-](\d{4})$/,
      "$3-$2-$1"
    );

    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date)
    ) {
      skipped.push(line);

      continue;
    }

    const take = () => {
      let last = bits.pop() ?? "";

      if (/^(CR|DR)$/i.test(last)) {
        last =
          (bits.pop() ?? "") + last;
      }

      const match = last.match(
        /^([+-]?)(?:R)?(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})(CR|DR)?$/i
      );

      if (
        !match ||
        (match[1] && match[4])
      ) {
        return "";
      }

      if (bits.at(-1) === "R") {
        bits.pop();
      }

      return (
        (
          match[1] === "-" ||
          match[4]?.toUpperCase() === "DR"
            ? "-"
            : ""
        ) +
        match[2].replaceAll(",", "") +
        "." +
        match[3]
      );
    };

    if (balance && !take()) {
      skipped.push(line);

      continue;
    }

    const value = take();

    const ref = bits.join(" ");

    if (
      !value ||
      !ref ||
      /[",]/.test(ref) ||
      /\d\.\d{2}(?:CR|DR)?$/i.test(ref)
    ) {
      skipped.push(line);

      continue;
    }

    rows.push(
      [
        date,
        ref,
        value
      ].join(",")
    );
  }

  return {
    csv: rows.join("\n"),

    skipped
  };
}

export async function pdfLines(
  file: File
) {
  if (file.size > 8000000) {
    throw Error(
      "PDF exceeds 8 MB"
    );
  }

  const pdf = await import(
    "pdfjs-dist"
  );

  pdf.GlobalWorkerOptions.workerSrc =
    new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url
    ).toString();

  const task = pdf.getDocument({
    data: new Uint8Array(
      await file.arrayBuffer()
    ),

    useSystemFonts: false,

    disableFontFace: true
  });

  task.onPassword = () => {
    void task.destroy();
  };

  try {
    const doc = await task.promise;

    if (doc.numPages > 40) {
      throw Error(
        "Split the PDF into at most 40 pages"
      );
    }

    const lines: string[] = [];

    let size = 0;

    for (
      let i = 1;
      i <= doc.numPages;
      i++
    ) {
      const page = await doc.getPage(i);

      const content =
        await page.getTextContent();

      const items = content.items.flatMap(
        x =>
          "str" in x && x.str.trim()
            ? [
                {
                  x: x.transform[4],

                  y: x.transform[5],

                  s: x.str.trim()
                }
              ]
            : []
      );

      if (
        !items.length ||
        page.rotate !== 0
      ) {
        throw Error(
          "Scanned, empty or rotated page " +
          i +
          ". Use a text PDF or CSV."
        );
      }

      const groups: {
        y: number;
        parts: typeof items;
      }[] = [];

      for (
        const item of items.sort(
          (a, b) => b.y - a.y
        )
      ) {
        size += item.s.length + 1;

        if (size > 500000) {
          throw Error(
            "Too much text. Split the statement."
          );
        }

        const last = groups.at(-1);

        if (
          last &&
          Math.abs(last.y - item.y) < 2
        ) {
          last.parts.push(item);
        } else {
          groups.push({
            y: item.y,

            parts: [item]
          });
        }
      }

      for (const g of groups) {
        lines.push(
          g.parts
            .sort(
              (a, b) => a.x - b.x
            )
            .map(x => x.s)
            .join(" ")
        );
      }

      page.cleanup();
    }

    return lines;
  } finally {
    await task.destroy();
  }
}
