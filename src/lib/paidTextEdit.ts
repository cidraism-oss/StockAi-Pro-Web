/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   INTERNAL TEXT REVISION GENERATOR
   ========================================== */

/* ==========================================
   IDENTIFY SUPPORTED LOCAL INSTRUCTIONS
   ========================================== */

export function localEdit(
  note: string
) {
  const m =
    /^(?:add|append) (paragraph|heading) "([^"\r\n]+)"[.!]?$/i.exec(
      note.trim()
    );

  return m
    ? {
        kind:
          m[1].toLowerCase(),

        text:
          m[2]
      }
    : null;
}

/* ==========================================
   EXTRACT CUSTOMER-SUPPLIED TEXT
   ========================================== */

export function quotedText(
  note: string
) {
  return (
    /^[^"\r\n]*"([^"\r\n]+)"[^"\r\n]*$/.exec(
      note
    )?.[1] ?? ""
  );
}

/* ==========================================
   GENERATE CONTROLLED PAGE MODIFICATION
   ========================================== */

export function appendText(
  source: string,

  kind: string,

  text: string
) {
  /* ========================================
     VALIDATE MODIFICATION TYPE
     ======================================== */

  if (
    ![
      "paragraph",
      "heading"
    ].includes(kind) ||

    !text.trim() ||

    text.length > 500 ||

    /[\x00-\x1f\u2028\u2029\u202a-\u202e\u2066-\u2069]/.test(
      text
    ) ||

    source.split("<main>").length !== 2 ||

    source.split("</main>").length !== 2 ||

    !/return\s*\(\s*<main>[\s\S]*<\/main>\s*\);?\s*}\s*$/.test(
      source
    )
  ) {
    throw Error(
      "Review page structure"
    );
  }

  /* ========================================
     SELECT APPROVED HTML ELEMENT
     ======================================== */

  const tag =
    kind === "heading"

      ? "h2"

      : "p";

  /* ========================================
     PRESERVE CUSTOMER TEXT AS LITERAL DATA
     ======================================== */

  const literal = JSON.stringify(text)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e");

  const line =
    "<" +

    tag +

    ">{" +

    literal +

    "}</" +

    tag +

    ">";

  /* ========================================
     PREVENT DUPLICATE CONTENT
     ======================================== */

  if (source.includes(line)) {
    throw Error(
      "Already present"
    );
  }

  /* ========================================
     RETURN MODIFIED SOURCE
     ======================================== */

  return source.replace(
    "</main>",

    () =>
      line +

      "\n    </main>"
  );
}
