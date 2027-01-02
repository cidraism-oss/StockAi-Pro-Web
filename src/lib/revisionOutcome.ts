import type {
  Firestore
} from "firebase-admin/firestore";

import type {
  Scope
} from "./knowledgePrivacy";

import {
  memory,

  patternFor,

  counts
} from "./revisionPatternMemory";

// Call only with a verified final result
// and a stable server attempt ID.

export async function recordRevisionOutcome(
  db: Firestore,

  scope: Scope,

  attempt: string,

  note: string,

  result:
    | "verified"
    | "failed"
    | "restored"
) {
  if (
    ![
      "verified",
      "failed",
      "restored"
    ].includes(result)
  ) {
    throw Error(
      "Invalid outcome"
    );
  }

  const store =
    memory(db, scope);

  const key =
    patternFor(note);

  const ref =
    store.pattern(key);

  const event =
    store.event(attempt);

  return db.runTransaction(
    async tx => {
      const seen =
        (await tx.get(event)).data();

      if (seen) {
        if (
          seen.key !== key ||

          seen.result !== result
        ) {
          throw Error(
            "Conflicting outcome"
          );
        }

        return false;
      }

      const row =
        (await tx.get(ref)).data();

      if (
        row &&

        row.key !== key
      ) {
        throw Error(
          "Pattern mismatch"
        );
      }

      const {
        wins,
        losses
      } = counts(
        row ?? {
          wins: 0,

          losses: 0
        }
      );

      const success =
        result === "verified";

      const status =
        row?.status === "blocked"

          ? "blocked"

          : success &&
            row?.status === "approved"

            ? "approved"

            : "pending";

      const at =
        Date.now();

      tx.create(
        event,

        {
          key,

          result,

          at
        }
      );

      tx.set(
        ref,

        {
          key,

          status,

          wins:
            wins + Number(success),

          losses:
            losses + Number(!success),

          updatedAt:
            at
        },

        {
          merge: true
        }
      );

      return true;
    }
  );
}
