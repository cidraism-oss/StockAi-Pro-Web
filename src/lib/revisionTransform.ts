import ts from "typescript";

import {
  revisionDigest,

  revisionStructure,

  verifyRevisionTarget
} from "./revisionDependencies";

import type {
  RevisionTarget
} from "./revisionDependencies";

import {
  revisionOperation
} from "./revisionOperations";

import {
  revisionBlock
} from "./revisionTemplates";

import {
  appendText
} from "./paidTextEdit";

export function revisionTransform(
  source: string,

  target: RevisionTarget,

  note: string
) {
  verifyRevisionTarget(
    target,

    source
  );

  const {
    root,

    imports
  } = revisionStructure(
    source
  );

  const op =
    revisionOperation(
      note
    );

  const block =
    revisionBlock(
      op.kind,

      op.text
    );

  let updated: string;

  if (
    op.action === "add"
  ) {
    updated = appendText(
      source,

      op.kind,

      op.text
    );

  } else {
    const matches =
      root.children.filter(
        n =>
          ts.isJsxElement(n) &&

          n.getText() === block
      );

    if (
      matches.length !== 1
    ) {
      throw Error(
        "Expected one literal block"
      );
    }

    const next =
      op.action === "remove"
        ? ""
        : revisionBlock(
            op.kind,

            op.replacement
          );

    if (
      next &&

      source.includes(next)
    ) {
      throw Error(
        "Already present"
      );
    }

    updated =
      source.slice(
        0,

        matches[0].getStart()
      ) +

      next +

      source.slice(
        matches[0].end
      );
  }

  const after =
    revisionStructure(
      updated
    );

  if (
    JSON.stringify(imports) !==
    JSON.stringify(after.imports)
  ) {
    throw Error(
      "Imports changed"
    );
  }

  return {
    source:
      updated,

    change: {
      ...target,

      resultDigest:
        revisionDigest(updated)
    }
  };
}
