import type {
  Firestore
} from "firebase-admin/firestore";

import type {
  Scope
} from "./knowledgePrivacy";

import {
  memory,
  counts
} from "./revisionPatternMemory";

import type {
  Pattern
} from "./revisionPatternMemory";

export async function reviewRevisionPattern(
  db: Firestore,

  scope: Scope,

  actor: string,

  key: Pattern,

  expectedAttempts: number,

  approve: boolean
) {
  if (
    !actor ||

    actor !==
      process.env.STOCKAI_OWNER_UID ||

    typeof approve !== "boolean"
  ) {
    throw Error(
      "Approval denied"
    );
  }

  const ref =
    memory(db, scope)
      .pattern(key);

  await db.runTransaction(
    async tx => {
      const row =
        (await tx.get(ref)).data();

      if (
        !row ||

        row.key !== key
      ) {
        throw Error(
          "Unknown pattern"
        );
      }

      const {
        wins,
        losses
      } = counts(row);

      if (
        wins + losses !==
        expectedAttempts
      ) {
        throw Error(
          "Refresh review"
        );
      }

      if (
        approve &&

        wins <= losses
      ) {
        throw Error(
          "Insufficient evidence"
        );
      }

      tx.update(
        ref,

        {
          status:
            approve
              ? "approved"
              : "blocked",

          reviewedAt:
            Date.now(),

          reviewedAttempts:
            expectedAttempts
        }
      );
    }
  );
}
