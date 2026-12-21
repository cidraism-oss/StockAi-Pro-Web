import "server-only";

import type {
  DocumentSnapshot,
  Transaction
} from "firebase-admin/firestore";

import {
  clean,
  fields,
  keys
} from "./businessProfile";

import {
  inspect,
  type Rule
} from "./buildGuard";

import {
  rankNotes,
  type Note
} from "./memorySearch";

export function terms(
  text: string
) {
  const tokens =
    text
      .normalize("NFKC")
      .toLowerCase()
      .match(
        /[\p{L}\p{N}]+/gu
      ) ?? [];

  return [
    ...new Set(
      tokens.filter(
        t => t.length <= 80
      )
    )
  ];
}

export async function searchApproved(
  tx: Transaction,

  profile: DocumentSnapshot,

  question: string,

  rules: Rule[]
) {
  const notes: Note[] = [];

  function add(
    kind: string,

    text: string
  ) {
    if (
      inspect(
        text,
        rules
      ).action === "allow"
    ) {
      notes.push({
        seq: notes.length + 1,

        kind,

        text,

        at: 0
      });
    }
  }

  const facts = clean(
    profile.get("approved")
  );

  if (facts) {
    for (const k of keys) {
      if (facts[k]) {
        add(
          "Profile",

          fields[k] +
            " · " +
            facts[k]
        );
      }
    }
  }

  const words = terms(
    question
  ).filter(
    w =>
      !/^(a|an|the|how|is|are|do|you|what|can|for|and|of|to|in|my|please)$/.test(
        w
      )
  );

  let limited =
    words.length > 12;

  if (words.length) {
    const rows = await tx.get(
      profile.ref
        .collection("knowledge")
        .where(
          "terms",

          "array-contains-any",

          words.slice(0, 12)
        )
        .limit(81)
    );

    limited ||= rows.size > 80;

    for (
      const row of
      rows.docs.slice(0, 80)
    ) {
      const item =
        row.get("approved");

      if (
        item &&

        typeof item.title ===
          "string" &&

        typeof item.text ===
          "string"
      ) {
        add(
          row.id,

          row.id +
            " · " +

            item.kind +
            " · " +

            item.title +
            " · " +

            item.text
        );
      }
    }
  }

  return {
    limited,

    matches: rankNotes(
      notes,

      question
    ).map(
      m => ({
        code: m.note.kind,

        text: m.note.text
      })
    )
  };
}
