import "server-only";

import {
  FieldValue,
  type Firestore,
  type Transaction
} from "firebase-admin/firestore";

const teams = {
  finance: [
    "ledger",
    "payroll",
    "stock",
    "currency"
  ],

  commerce: [
    "shop",
    "payments"
  ],

  bookings: [
    "booking"
  ],

  logistics: [
    "maps",
    "tracking"
  ],

  documents: [
    "documents",
    "files"
  ],

  membership: [
    "auth"
  ],

  general: []
};

type Mode =
  | "test"
  | "live";

const tips = {
  imports:
    "Check relative paths and named versus default exports.",

  translations:
    "Use only translation keys exported by the supplied dictionary.",

  TS2322:
    "Match prop and return types exactly.",

  TS2339:
    "Check property names against actual object types.",

  TS2345:
    "Verify argument types before calling functions.",

  TS2307:
    "Resolve imports against the supplied manifest.",

  TS7006:
    "Give callback parameters explicit types when inference is unavailable."
};

function profiles(
  db: Firestore,
  mode: Mode,
  features: string[]
) {
  if (
    mode !== "test" &&
    mode !== "live"
  ) {
    throw Error(
      "Invalid mode"
    );
  }

  const matches =
    Object.entries(teams)

      .filter(
        ([, ids]) =>
          ids.some(
            id => features.includes(id)
          )
      )

      .map(
        ([name]) => name
      );

  return (
    matches.length
      ? matches
      : ["general"]
  ).map(
    name =>
      db.collection(
        "coreSpecialists"
      ).doc(
        "website-v1-" +
        mode +
        "-" +
        name
      )
  );
}

export function learn(
  db: Firestore,
  tx: Transaction,
  mode: Mode,
  features: string[],
  issues: string[]
) {
  const counts: Record<
    string,
    FieldValue
  > = {};

  for (
    const issue of new Set(issues)
  ) {
    if (
      Object.hasOwn(
        tips,
        issue
      )
    ) {
      counts[issue] =
        FieldValue.increment(1);
    }
  }

  for (
    const ref of profiles(
      db,
      mode,
      features
    )
  ) {
    tx.set(
      ref,

      {
        checked:
          FieldValue.increment(1),

        clean:
          FieldValue.increment(
            issues.length
              ? 0
              : 1
          ),

        ...(
          Object.keys(counts).length
            ? { counts }
            : {}
        )
      },

      {
        merge: true
      }
    );
  }
}

export async function assign(
  db: Firestore,
  mode: Mode,
  features: string[]
) {
  const docs =
    await db.getAll(
      ...profiles(
        db,
        mode,
        features
      )
    );

  const scores =
    new Map<string, number>();

  for (
    const doc of docs
  ) {
    const total =
      doc.get("checked");

    if (
      !Number.isSafeInteger(total) ||
      total < 1
    ) {
      continue;
    }

    for (
      const [
        key,
        tip
      ] of Object.entries(tips)
    ) {
      const n =
        doc.get(
          "counts." + key
        );

      if (
        Number.isSafeInteger(n) &&
        n > 0 &&
        n <= total
      ) {
        scores.set(
          tip,

          Math.max(
            scores.get(tip) ?? 0,

            n / (total + 3)
          )
        );
      }
    }
  }

  return {
    profiles:
      docs.map(
        d => d.id
      ),

    guidance:
      [...scores]

        .sort(
          (a, b) =>
            b[1] - a[1]
        )

        .slice(0, 3)

        .map(
          ([tip]) => tip
        )
  };
}
