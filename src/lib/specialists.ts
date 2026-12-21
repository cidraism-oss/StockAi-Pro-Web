import "server-only";

import {
  FieldValue,
  type Firestore,
  type Transaction
} from "firebase-admin/firestore";

const teams: Record<string, string[]> = {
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

export function specialistRef(
  db: Firestore,
  mode: Mode,
  team: string
) {
  if (
    !["test", "live"].includes(mode) ||

    !Object.hasOwn(teams, team)
  ) {
    throw Error(
      "Invalid specialist"
    );
  }

  return db.collection(
    "coreSpecialists"
  ).doc(
    "website-v1-" +
    mode +
    "-" +
    team
  );
}

function profiles(
  db: Firestore,
  mode: Mode,
  features: string[]
) {
  const names = Object.keys(teams)
    .filter(
      name =>
        teams[name].some(
          id => features.includes(id)
        )
    );

  return (
    names.length
      ? names
      : ["general"]
  ).map(
    name =>
      specialistRef(
        db,
        mode,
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
      Object.hasOwn(tips, issue)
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

function evidence(
  doc: FirebaseFirestore.DocumentSnapshot
) {
  const checked =
    doc.get("checked") ?? 0;

  if (
    !Number.isSafeInteger(checked) ||
    checked < 0
  ) {
    throw Error(
      "Invalid sample"
    );
  }

  return Object.entries(tips)
    .flatMap(
      ([issue, tip]) => {
        const count =
          doc.get("counts." + issue);

        return (
          Number.isSafeInteger(count) &&

          count > 0 &&

          count <= checked
        )
          ? [
              {
                issue,

                tip,

                count,

                score:
                  count / (checked + 3)
              }
            ]
          : [];
      }
    )
    .sort(
      (a, b) =>
        b.score - a.score
    );
}

export async function assign(
  db: Firestore,
  mode: Mode,
  features: string[]
) {
  const docs = await db.getAll(
    ...profiles(
      db,
      mode,
      features
    )
  );

  const scores =
    new Map<string, number>();

  const active: string[] = [];

  for (const doc of docs) {
    if (
      (
        doc.get("paused") ?? false
      ) !== false
    ) {
      continue;
    }

    active.push(doc.id);

    const total =
      doc.get("checked");

    if (
      !Number.isSafeInteger(total) ||
      total < 1
    ) {
      continue;
    }

    for (
      const {
        tip,
        score
      } of evidence(doc)
    ) {
      scores.set(
        tip,

        Math.max(
          scores.get(tip) ?? 0,

          score
        )
      );
    }
  }

  return {
    profiles: active,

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

export async function specialistReport(
  db: Firestore,
  mode: Mode
) {
  const names = Object.keys(teams);

  const docs = await db.getAll(
    ...names.map(
      name =>
        specialistRef(
          db,
          mode,
          name
        )
    )
  );

  return docs.map(
    (doc, index) => {
      const team =
        names[index];

      const checked =
        doc.get("checked") ?? 0;

      const clean =
        doc.get("clean");

      const rate =
        checked > 0 &&

        Number.isSafeInteger(clean) &&

        clean >= 0 &&

        clean <= checked

          ? Math.round(
              100 * clean / checked
            )

          : null;

      return {
        team,

        features:
          teams[team],

        checked,

        rate,

        paused:
          (
            doc.get("paused") ?? false
          ) !== false,

        revision:
          doc.get("controlRevision") ?? 0,

        lessons:
          evidence(doc).map(
            ({
              issue,
              tip,
              count
            }) => ({
              issue,

              tip,

              count
            })
          )
      };
    }
  );
}
