export type Scan = (
  file: File,
  digest: string
) => Promise<"clean" | "blocked" | "unknown">;

export function checkRows(csv: string) {
  if (new TextEncoder().encode(csv).length > 250000) {
    throw Error(
      "Split the statement into files up to 250 KB."
    );
  }

  if (
    /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(
      csv.replace(/\r?\n/g, "")
    )
  ) {
    throw Error(
      "Unexpected control characters in statement."
    );
  }

  const [header, ...rows] = csv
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

  for (const [i, row] of rows.entries()) {
    const fields = row
      .split(",")
      .map(s => s.trim());

    const [date, ref, amount] = fields;

    if (
      fields.length !== 3 ||
      !/^20\d\d-\d\d-\d\d$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date ||
      !ref ||
      ref.length > 100 ||
      ref.includes('"') ||
      /^[=+@-]/.test(
        ref.normalize("NFKC").trim()
      ) ||
      !/^-?\d{1,10}(?:\.\d{1,2})?$/.test(amount)
    ) {
      throw Error(
        "Check date, reference or amount on line " +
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
  const name = file.name.normalize("NFKC");

  const pdf = /\.pdf$/i.test(name);

  const types = pdf
    ? ["application/pdf"]
    : [
        "text/csv",
        "application/csv",
        "application/vnd.ms-excel",
        "text/plain"
      ];

  if (
    !/\.(csv|pdf)$/i.test(file.name) ||
    name.length > 255 ||
    /[\p{Cc}\p{Cf}\\/:]|\.(exe|cmd|bat|js|vbs|ps1|html?|zip|scr|msi|pdf|csv|lnk|com|jar|svg)\s*\./iu.test(
      name
    ) ||
    (
      file.type &&
      !types.includes(
        file.type.toLowerCase().split(";")[0].trim()
      )
    )
  ) {
    throw Error(
      "Check the filename and file type. Use an original CSV or PDF."
    );
  }

  if (
    !file.size ||
    file.size > (pdf ? 8000000 : 250000)
  ) {
    throw Error(
      "Choose a nonempty PDF up to 8 MB or CSV up to 250 KB."
    );
  }

  const bytes = await file.arrayBuffer();

  if (bytes.byteLength !== file.size) {
    throw Error("Incomplete statement.");
  }

  let csv = "";

  if (pdf) {
    const raw = new TextDecoder(
      "latin1"
    ).decode(bytes);

    const end =
      /startxref\s+(\d+)\s+%%EOF\s*$/.exec(
        raw.slice(-2048)
      );

    if (
      !/^%PDF-(1\.[0-7]|2\.0)[\r\n]/.test(raw) ||
      !end ||
      Number(end[1]) < 1 ||
      Number(end[1]) >= bytes.byteLength
    ) {
      throw Error(
        "Unrecognised or incomplete PDF."
      );
    }

    const names = raw.replace(
      /#([\da-f]{2})/gi,
      (_, hex) =>
        String.fromCharCode(parseInt(hex, 16))
    );

    if (
      /\/(JavaScript|JS|Launch|EmbeddedFiles?|OpenAction|AA|RichMedia|XFA|SubmitForm|Encrypt|ImportData|GoToR|GoToE|Sound|Movie|FileAttachment|Rendition)\b/i.test(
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
        { fatal: true }
      ).decode(bytes);
    } catch {
      throw Error(
        "Export the CSV as UTF-8."
      );
    }

    checkRows(csv);
  }

  const digest = Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        bytes
      )
    ),
    n => n.toString(16).padStart(2, "0")
  ).join("");

  if (
    scan &&
    await scan(file, digest) !== "clean"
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
