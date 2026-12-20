export type Scan = (
  file: File,
  digest: string
) => Promise<
  "clean" |
  "blocked" |
  "unknown"
>;

export function checkRows(
  csv: string
) {
  if (
    new TextEncoder()
      .encode(csv)
      .length > 250000
  ) {
    throw Error(
      "Split the statement into files of at most 250 KB."
    );
  }

  if (
    /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u
      .test(
        csv.replace(
          /\r\n/g,
          "\n"
        )
      )
  ) {
    throw Error(
      "Unexpected control characters in statement."
    );
  }

  const [
    header,
    ...rows
  ] = csv
    .trim()
    .split(/\r?\n/);

  if (
    header.toLowerCase() !==
      "date,reference,amount" ||

    rows.length > 2000
  ) {
    throw Error(
      "Use date,reference,amount and at most 2,000 transactions."
    );
  }

  for (
    const [
      i,
      row
    ] of rows.entries()
  ) {
    const fields = row
      .split(",")
      .map(
        value => value.trim()
      );

    if (
      fields.length !== 3 ||

      fields.some(
        value =>
          /^[=+@]/.test(value)
      ) ||

      /^-/.test(fields[0]) ||

      /^-/.test(fields[1]) ||

      (
        fields[2].startsWith("-") &&

        !/^-\d+(?:\.\d{1,2})?$/.test(
          fields[2]
        )
      )
    ) {
      throw Error(
        "Check delimiters or formula-like fields on line " +
          (i + 2) +
          "."
      );
    }
  }
}

export async function screenStatement(
  file: File,

  scan?: Scan
) {
  const pdf =
    /\.pdf$/i.test(file.name);

  const types = pdf
    ? [
        "application/pdf"
      ]
    : [
        "text/csv",

        "application/csv",

        "application/vnd.ms-excel",

        "text/plain"
      ];

  if (
    (
      !pdf &&

      !/\.csv$/i.test(file.name)
    ) ||

    /[\p{Cc}\p{Cf}\\/]|\.([Ee][Xx][Ee]|cmd|bat|js|vbs|ps1|html?|zip|scr|msi|pdf|csv)\./iu.test(
      file.name
    ) ||

    (
      file.type &&

      !types.includes(
        file.type
          .toLowerCase()
          .split(";")[0]
          .trim()
      )
    )
  ) {
    throw Error(
      "Check the filename and file type. Use an original CSV or PDF."
    );
  }

  if (
    !file.size ||

    file.size > (
      pdf
        ? 8000000
        : 250000
    )
  ) {
    throw Error(
      "Choose a nonempty PDF up to 8 MB or CSV up to 250 KB."
    );
  }

  const bytes =
    await file.arrayBuffer();

  const digest = Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",

        bytes
      )
    ),

    value =>
      value
        .toString(16)
        .padStart(2, "0")
  ).join("");

  let csv = "";

  if (pdf) {
    const raw =
      new TextDecoder(
        "latin1"
      ).decode(bytes);

    if (
      !/^%PDF-(1\.[0-7]|2\.0)[\r\n]/.test(
        raw
      ) ||

      !/startxref\s+\d+\s+%%EOF\s*$/.test(
        raw.slice(-2048)
      )
    ) {
      throw Error(
        "Unrecognised or incomplete PDF."
      );
    }

    const names = raw.replace(
      /#([\da-f]{2})/gi,

      (_, hex) =>
        String.fromCharCode(
          parseInt(hex, 16)
        )
    );

    if (
      /\/(JavaScript|JS|Launch|EmbeddedFiles?|OpenAction|AA|RichMedia|XFA|SubmitForm|Encrypt)\b/i.test(
        names
      )
    ) {
      throw Error(
        "Restricted PDF feature. Request a plain statement or CSV."
      );
    }
  } else {
    try {
      csv = new TextDecoder(
        "utf-8",

        {
          fatal: true
        }
      ).decode(bytes);
    } catch {
      throw Error(
        "Export the CSV as UTF-8."
      );
    }

    checkRows(csv);
  }

  // A connected scanner must explicitly
  // clear the document before processing.

  if (
    scan &&

    await scan(
      file,

      digest
    ) !== "clean"
  ) {
    throw Error(
      "Scanner clearance unavailable."
    );
  }

  return {
    pdf,

    digest,

    csv
  };
}
