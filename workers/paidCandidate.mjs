import {
  hash
} from "../src/lib/previewAccess.mjs";

import {
  verifySource
} from "../src/lib/releaseSource.mjs";

import {
  appendText,
  localEdit,
  quotedText
} from "../src/lib/paidTextEdit.ts";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   PAID REVISION CANDIDATE VALIDATION
   ========================================== */

export const digest = value =>
  hash(
    JSON.stringify(value)
  );

/* ==========================================
   RECONSTRUCT VERIFIED WEBSITE PACKAGE
   ========================================== */

export function unpack(
  record,
  chunks
) {
  const entries = verifySource(
    record,

    chunks,

    true
  );

  const bytes =
    Buffer.concat(chunks);

  const files =
    new Map();

  let offset = 0;

  for (const e of entries) {
    files.set(
      e.path,

      bytes
        .subarray(
          offset,

          offset + e.size
        )
        .toString("utf8")
    );

    offset += e.size;
  }

  return files;
}

/* ==========================================
   COMPARE ORIGINAL AND REVISED SOURCE
   ========================================== */

export function compareFiles(
  original,

  candidate,

  targets,

  draft,

  note
) {
  const {
    edit,

    changes,

    method
  } = draft;

  const local =
    localEdit(note);

  /* ========================================
     VERIFY REVISION INSTRUCTIONS
     ======================================== */

  if (
    !targets.length ||

    changes.length !== targets.length ||

    candidate.size !== original.size ||

    !(
      method === "local"

        ? (
            local?.kind === edit.kind &&

            local?.text === edit.text
          )

        : (
            method === "external" &&

            !local &&

            quotedText(note) === edit.text
          )
    )
  ) {
    throw Error(
      "Invalid edit"
    );
  }

  const expected =
    new Map(original);

  const seen =
    new Set();

  /* ========================================
     RECREATE EVERY APPROVED MODIFICATION
     ======================================== */

  for (
    const [
      i,

      t
    ] of targets.entries()
  ) {
    const path =
      t.page === 1

        ? "src/app/page.tsx"

        : "src/app/page-" +
          t.page +
          "/page.tsx";

    const c =
      changes[i];

    const before =
      original.get(path);

    /* VERIFY TARGET PAGE */

    if (
      !Number.isInteger(t.page) ||

      t.page < 1 ||

      t.page > 100 ||

      seen.has(path) ||

      !before ||

      t.path !== path ||

      c.path !== path ||

      c.page !== t.page ||

      c.digest !== t.digest ||

      digest(before) !== t.digest
    ) {
      throw Error(
        "Invalid target"
      );
    }

    seen.add(path);

    /* REGENERATE EXPECTED SOURCE */

    const after = appendText(
      before,

      edit.kind,

      edit.text
    );

    if (
      digest(after) !== c.resultDigest
    ) {
      throw Error(
        "Changed output"
      );
    }

    expected.set(
      path,

      after
    );
  }

  /* ========================================
     VERIFY ALL UNAFFECTED WEBSITE FILES
     ======================================== */

  for (
    const [
      path,

      text
    ] of expected
  ) {
    if (
      candidate.get(path) !== text
    ) {
      throw Error(
        "Unexpected file change"
      );
    }
  }

  return candidate;
}
