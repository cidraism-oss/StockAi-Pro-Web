import "server-only";

import {
  FieldValue,
  type Firestore,
  type Transaction
} from "firebase-admin/firestore";

import {
  compareTemplates,
  groups
} from "./templateEvidence";

import {
  sectors
} from "./interview";

import {
  modules
} from "./databaseSchema";

type Mode =
  | "test"
  | "live";

function sectorRef(
  db: Firestore,
  mode: Mode,
  sector: string
) {
  if (
    !["test", "live"].includes(mode) ||

    !Object.hasOwn(
      sectors,
      sector
    )
  ) {
    throw Error(
      "Invalid sector"
    );
  }

  return db.collection(
    "coreSectorMemory"
  ).doc(
    "website-v1-" +
    mode +
    "-" +
    sector
  );
}

// Called inside the verified package
// transaction before any writes.

export async function recordSector(
  db: Firestore,
  tx: Transaction,
  mode: Mode,
  owner: string,
  version: number,
  fingerprint: string,
  features: string[],
  repaired: boolean,
  entries?: unknown,
  pages?: unknown
) {
  if (
    !Number.isSafeInteger(version) ||

    version < 1 ||

    !fingerprint
  ) {
    return;
  }

  const brief = await tx.get(
    db.collection("customers")
      .doc(owner)
      .collection("interviews")
      .doc("scope")
      .collection("versions")
      .doc(String(version))
  );

  const sector =
    brief.get("answers.sector");

  if (
    !brief.exists ||

    brief.get("owner") !== owner ||

    brief.get("version") !== version ||

    brief.get("fingerprint") !==
      fingerprint ||

    brief.get("status") !==
      "Customer confirmed" ||

    brief.get("pending")?.length !== 0 ||

    brief.get("answers.engine") !==
      "website" ||

    typeof sector !== "string" ||

    !Object.hasOwn(
      sectors,
      sector
    )
  ) {
    return;
  }

  const counts: Record<
    string,
    FieldValue
  > = {};

  for (
    const id of new Set(features)
  ) {
    if (
      !Object.hasOwn(
        modules,
        id
      )
    ) {
      return;
    }

    counts[id] =
      FieldValue.increment(1);
  }

  const checks =
    compareTemplates(
      entries,
      pages,
      features
    );

  const results: Record<
    string,
    {
      checked: FieldValue;
      matched: FieldValue;
    }
  > = {};

  for (
    const [key, pass] of
    Object.entries(checks ?? {})
  ) {
    results[key] = {
      checked:
        FieldValue.increment(1),

      matched:
        FieldValue.increment(
          pass ? 1 : 0
        )
    };
  }

  tx.set(
    sectorRef(
      db,
      mode,
      sector
    ),

    {
      ...(
        checks
          ? {
              templateChecks:
                results
            }
          : {}
      ),

      packages:
        FieldValue.increment(1),

      repaired:
        FieldValue.increment(
          repaired ? 1 : 0
        ),

      ...(
        features.length
          ? { counts }
          : {}
      )
    },

    {
      merge: true
    }
  );
}

export async function sectorReport(
  db: Firestore,
  mode: Mode
) {
  const ids =
    Object.keys(sectors);

  const catalog =
    Object.keys(modules).sort();

  const docs = await db.getAll(
    ...ids.map(
      id =>
        sectorRef(
          db,
          mode,
          id
        )
    )
  );

  return docs.map(
    (doc, index) => {
      const id =
        ids[index];

      const total =
        doc.get("packages") ?? 0;

      const repaired =
        doc.get("repaired") ?? 0;

      if (
        !Number.isSafeInteger(total) ||

        total < 0 ||

        !Number.isSafeInteger(repaired) ||

        repaired < 0 ||

        repaired > total
      ) {
        throw Error(
          "Invalid package counts"
        );
      }

      const features = catalog
        .map(
          name => {
            const count =
              doc.get(
                "counts." + name
              ) ?? 0;

            if (
              !Number.isSafeInteger(count) ||

              count < 0 ||

              count > total
            ) {
              throw Error(
                "Invalid module count"
              );
            }

            return {
              name,

              count
            };
          }
        )
        .filter(
          f => f.count > 0
        )
        .sort(
          (a, b) =>
            b.count - a.count
        );

      const templates =
        Object.entries(groups)
          .map(
            ([key, label]) => {
              const checked =
                doc.get(
                  "templateChecks." +
                  key +
                  ".checked"
                ) ?? 0;

              const matched =
                doc.get(
                  "templateChecks." +
                  key +
                  ".matched"
                ) ?? 0;

              if (
                !Number.isSafeInteger(
                  checked
                ) ||

                !Number.isSafeInteger(
                  matched
                ) ||

                matched < 0 ||

                matched > checked ||

                checked > total
              ) {
                throw Error(
                  "Invalid template counts"
                );
              }

              return {
                key,

                label,

                checked,

                matched
              };
            }
          )
          .filter(
            t => t.checked > 0
          );

      return {
        templates,

        id,

        title:
          sectors[id],

        total,

        repaired,

        features,

        available:
          catalog.length,

        coverage:
          total && catalog.length

            ? Math.round(
                100 *
                features.length /
                catalog.length
              )

            : null
      };
    }
  );
}
