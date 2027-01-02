import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  scopeKey,
  digest
} from "./knowledgePrivacy";

import type {
  Scope
} from "./knowledgePrivacy";

import {
  revisionOperation
} from "./revisionOperations";

import {
  revisionBlock
} from "./revisionTemplates";

export const patterns = [
  "add-heading",
  "add-paragraph",
  "replace-heading",
  "replace-paragraph",
  "remove-heading",
  "remove-paragraph"
] as const;

export type Pattern =
  typeof patterns[number];

export function patternFor(
  note: string
): Pattern {
  const op =
    revisionOperation(note);

  revisionBlock(
    op.kind,
    op.text
  );

  if (
    op.action === "replace"
  ) {
    revisionBlock(
      op.kind,
      op.replacement
    );
  }

  const key = patterns.find(
    k =>
      k ===
      op.action + "-" + op.kind
  );

  if (!key) {
    throw Error(
      "Unsupported pattern"
    );
  }

  return key;
}

export function memory(
  db: Firestore,
  scope: Scope
) {
  const root = db
    .collection("coreProjectUsage")
    .doc(scopeKey(scope));

  return {
    pattern(key: Pattern) {
      if (
        !patterns.includes(key)
      ) {
        throw Error(
          "Invalid pattern"
        );
      }

      return root
        .collection(
          "revisionPatternsV1"
        )
        .doc(key);
    },

    event(id: string) {
      if (
        typeof id !== "string" ||

        !id.trim() ||

        id.length > 256
      ) {
        throw Error(
          "Invalid attempt"
        );
      }

      return root
        .collection(
          "revisionOutcomesV1"
        )
        .doc(digest(id));
    }
  };
}

export function counts(
  row: Record<string, unknown>
) {
  const {
    wins,
    losses
  } = row;

  if (
    typeof wins !== "number" ||

    typeof losses !== "number" ||

    wins < 0 ||

    losses < 0 ||

    !Number.isSafeInteger(wins) ||

    !Number.isSafeInteger(losses) ||

    !Number.isSafeInteger(
      wins + losses + 1
    )
  ) {
    throw Error(
      "Invalid learning counters"
    );
  }

  return {
    wins,
    losses
  };
}
