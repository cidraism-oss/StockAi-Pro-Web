import {
  pdfLines
} from "./statementPdf";

import {
  screenStatement
} from "./statementShield";

import type {
  Field
} from "./businessProfile";

export type Excerpt = {
  line: number;
  text: string;
  field: Field;
};

function category(
  text: string
): Field {
  if (
    /\b(price|prices|cost|vat|zar|nad|r\s*\d|n\$)/i.test(text)
  ) {
    return "prices";
  }

  if (
    /\b(hours|open|closed|monday|weekdays|weekends)\b/i.test(text)
  ) {
    return "hours";
  }

  if (
    /\b(warranty|returns?|refunds?|policy|policies)\b/i.test(text)
  ) {
    return "policies";
  }

  if (
    /\b(delivery|deliveries|service areas?|locations?)\b/i.test(text)
  ) {
    return "areas";
  }

  if (
    /@|\b(phone|email|contact|whatsapp|tel)\b/i.test(text)
  ) {
    return "contact";
  }

  if (
    /\b(product|products|services?|menu|item|sku)\b/i.test(text)
  ) {
    return "offerings";
  }

  return "overview";
}

function csvLines(
  text: string
) {
  const rows: string[][] = [];

  let row: string[] = [];

  let cell = "";

  let quoted = false;

  let closed = false;

  for (
    let i = 0;
    i <= text.length;
    i++
  ) {
    const c = text[i] ?? "\n";

    if (quoted) {
      if (c !== '"') {
        cell += c;
      } else if (
        text[i + 1] === '"'
      ) {
        cell += '"';

        i++;
      } else {
        quoted = false;

        closed = true;
      }
    } else if (
      c === "," ||
      c === "\n"
    ) {
      row.push(cell.trim());

      if (row.length > 30) {
        throw Error(
          "Use at most 30 columns."
        );
      }

      cell = "";

      closed = false;

      if (c === "\n") {
        if (row.some(Boolean)) {
          rows.push(row);
        }

        row = [];
      }
    } else if (
      c === '"' &&
      !cell &&
      !closed
    ) {
      quoted = true;
    } else if (
      closed ||
      c === '"'
    ) {
      throw Error(
        "Check the CSV quotation marks."
      );
    } else {
      cell += c;
    }
  }

  if (quoted) {
    throw Error(
      "Unclosed CSV quotation mark."
    );
  }

  const [
    header,
    ...records
  ] = rows;

  if (
    !header ||

    header.length < 2 ||

    header.some(
      h => !h || h.length > 80
    ) ||

    new Set(header).size !==
      header.length ||

    !records.length ||

    records.length > 2000
  ) {
    throw Error(
      "Use a comma-separated header and 1–2,000 data rows."
    );
  }

  return records.map(
    (record, i) => {
      if (
        record.length !==
        header.length
      ) {
        throw Error(
          "Check CSV record " +
            (i + 2)
        );
      }

      return record
        .map(
          (v, j) =>
            v
              ? header[j] + ": " + v
              : ""
        )
        .filter(Boolean)
        .join(" · ");
    }
  );
}

export async function extract(
  file: File
): Promise<Excerpt[]> {
  const csv =
    /\.csv$/i.test(file.name);

  let lines: string[];

  if (
    /\.pdf$/i.test(file.name)
  ) {
    await screenStatement(file);

    lines = await pdfLines(file);
  } else {
    if (
      !csv &&
      !/\.txt$/i.test(file.name)
    ) {
      throw Error(
        "Choose PDF, CSV or TXT."
      );
    }

    if (
      !file.size ||
      file.size > 250000
    ) {
      throw Error(
        "Use 1–250,000 bytes of text."
      );
    }

    const text = new TextDecoder(
      "utf-8",

      {
        fatal: true
      }
    )
      .decode(
        await file.arrayBuffer()
      )
      .replace(
        /\r\n?/g,
        "\n"
      );

    lines = csv
      ? csvLines(text)
      : text.split("\n");
  }

  const seen = new Set<string>();

  const result: Excerpt[] = [];

  let size = 0;

  for (
    const [i, line] of
    lines.entries()
  ) {
    if (
      /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(line)
    ) {
      throw Error(
        "Remove unsupported control characters."
      );
    }

    const text = line
      .replace(/\s+/g, " ")
      .trim();

    if (
      !text ||
      seen.has(text)
    ) {
      continue;
    }

    size += text.length;

    if (
      size > 500000 ||

      result.length >= 2000 ||

      text.length > 10000
    ) {
      throw Error(
        "Split the document into smaller sections."
      );
    }

    seen.add(text);

    result.push({
      line:
        i + (csv ? 2 : 1),

      text,

      field:
        category(text)
    });
  }

  if (!result.length) {
    throw Error(
      "No readable text found."
    );
  }

  return result;
}
