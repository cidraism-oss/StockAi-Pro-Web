import ts from "typescript";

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

import {
  revisionOperation
} from "../src/lib/revisionOperations.ts";

import {
  revisionBlock
} from "../src/lib/revisionTemplates.ts";

import {
  revisionStructure,

  verifyRevisionTarget
} from "../src/lib/revisionDependencies.ts";

export const digest =
  value =>
    hash(
      JSON.stringify(value)
    );

export function unpack(
  record,

  chunks
) {
  const entries =
    verifySource(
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

function replay(
  before,

  method,

  edit,

  note
) {
  if (
    method === "external"
  ) {
    if (
      localEdit(note) ||

      quotedText(note) !==
        edit.text ||

      /^(remove|replace)\b/i.test(
        note.trim()
      )
    ) {
      throw Error("Invalid edit");
    }

    return appendText(
      before,

      edit.kind,

      edit.text
    );
  }

  if (
    method !== "local"
  ) {
    throw Error("Invalid method");
  }

  const op =
    revisionOperation(note);

  const kind =
    op.action === "add"

      ? op.kind

      : op.action + "-" + op.kind;

  if (
    kind !== edit.kind ||

    (op.replacement ?? op.text) !==
      edit.text
  ) {
    throw Error("Invalid edit");
  }

  if (
    op.action === "add"
  ) {
    return appendText(
      before,

      op.kind,

      op.text
    );
  }

  const {
    root
  } = revisionStructure(before);

  const block =
    revisionBlock(
      op.kind,

      op.text
    );

  const matches =
    root.children.filter(
      n =>
        ts.isJsxElement(n) &&

        n.getText() === block
    );

  const next =
    op.action === "remove"

      ? ""

      : revisionBlock(
          op.kind,

          op.replacement
        );

  if (
    matches.length !== 1 ||

    (
      next &&

      before.includes(next)
    )
  ) {
    throw Error("Ambiguous edit");
  }

  const after =
    before.slice(
      0,

      matches[0].getStart()
    ) +

    next +

    before.slice(
      matches[0].end
    );

  revisionStructure(after);

  return after;
}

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

  if (
    !targets.length ||

    changes.length !==
      targets.length ||

    candidate.size !==
      original.size
  ) {
    throw Error("Invalid edit");
  }

  const expected =
    new Map(original);

  const seen =
    new Set();

  for (
    const [i, t] of targets.entries()
  ) {
    const c =
      changes[i];

    const before =
      original.get(t.path);

    verifyRevisionTarget(
      t,

      before
    );

    if (
      seen.has(t.path) ||

      c.path !== t.path ||

      c.page !== t.page ||

      c.digest !== t.digest
    ) {
      throw Error("Invalid target");
    }

    seen.add(t.path);

    const after =
      replay(
        before,

        method,

        edit,

        note
      );

    if (
      digest(after) !==
      c.resultDigest
    ) {
      throw Error("Changed output");
    }

    expected.set(
      t.path,

      after
    );
  }

  for (
    const [path, text] of expected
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
