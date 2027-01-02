import type {
  Firestore
} from "firebase-admin/firestore";

import type {
  Scope
} from "./knowledgePrivacy";

import {
  memory,
  patterns,
  counts
} from "./revisionPatternMemory";

export async function rankedPatterns(
  db: Firestore,
  scope: Scope
) {
  const store =
    memory(db, scope);

  const rows = await db.getAll(
    ...patterns.map(
      store.pattern
    )
  );

  return rows
    .flatMap(
      (snap, index) => {
        const row =
          snap.data();

        const key =
          patterns[index];

        if (
          !row ||

          row.status !== "approved" ||

          row.key !== key
        ) {
          return [];
        }

        const {
          wins,
          losses
        } = counts(row);

        if (
          !wins ||

          wins <= losses
        ) {
          return [];
        }

        return [
          {
            key,

            wins,

            losses,

            score:
              (wins + 1) /
              (wins + losses + 2)
          }
        ];
      }
    )
    .sort(
      (a, b) =>
        b.score - a.score ||

        b.wins - a.wins ||

        a.key.localeCompare(
          b.key
        )
    );
}
