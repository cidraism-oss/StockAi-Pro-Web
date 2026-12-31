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

/* ==========================================
   STOCKAI-CORE INDUSTRY INTELLIGENCE
   ========================================== */

type Mode = "test" | "live";

/* INDUSTRY MEMORY REFERENCE */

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
    throw Error("Invalid sector");
  }

  return db
    .collection("coreSectorMemory")
    .doc(
      "website-v1-" +
      mode +
      "-" +
      sector
    );
}

/* ==========================================
   RECORD VERIFIED INDUSTRY EXPERIENCE

   Called inside the verified package
   transaction before other writes.
   ========================================== */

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

  /* VERIFY CUSTOMER APPROVED BRIEF */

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

    !Object.hasOwn(sectors, sector)
  ) {
    return;
  }

  /* COUNT UNIQUE FUNCTIONAL MODULES */

  const counts: Record<
    string,
    FieldValue
  > = {};

  for (const id of new Set(features)) {
    if (!Object.hasOwn(modules, id)) {
      return;
    }

    counts[id] =
      FieldValue.increment(1);
  }

  /* COMPARE VALIDATED REUSABLE TEMPLATES */

  const checks = compareTemplates(
    entries,
    pages,
    features
  );

  const results = Object.fromEntries(
    Object.entries(checks ?? {}).map(
      ([key, pass]) => [
        key,
        {
          checked:
            FieldValue.increment(1),

          matched:
            FieldValue.increment(
              pass ? 1 : 0
            )
        }
      ]
    )
  );

  /* SAVE AGGREGATED INDUSTRY KNOWLEDGE */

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
              templateChecks: results
            }
          : {}
      ),

      packages:
        FieldValue.increment(1),

      repaired:
        FieldValue.increment(
          repaired ? 1 : 0
        ),

      lastVerifiedAt:
        FieldValue.serverTimestamp(),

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

/* ==========================================
   VALIDATE INDUSTRY STATISTICS
   ========================================== */

function count(
  value: number,
  max = Number.MAX_SAFE_INTEGER
) {
  if (
    !Number.isSafeInteger(value) ||
    value < 0 ||
    value > max
  ) {
    throw Error("Invalid sector count");
  }

  return value;
}

/* ==========================================
   SUPER ADMIN INDUSTRY INTELLIGENCE REPORT
   ========================================== */

export async function sectorReport(
  db: Firestore,
  mode: Mode
) {
  const ids = Object.keys(sectors);

  const catalog =
    Object.keys(modules).sort();

  const docs = await db.getAll(
    ...ids.map(
      id => sectorRef(db, mode, id)
    )
  );

  return docs.map(
    (doc, i) => {
      const id = ids[i];

      const total = count(
        doc.get("packages") ?? 0
      );

      const repaired = count(
        doc.get("repaired") ?? 0,
        total
      );

      /* MODULE EXPERIENCE */

      const features = catalog
        .map(name => ({
          name,

          count: count(
            doc.get("counts." + name) ?? 0,
            total
          )
        }))

        .filter(
          f => f.count > 0
        )

        .sort(
          (a, b) => b.count - a.count
        );

      /* TEMPLATE EXPERIENCE */

      const templates = Object.entries(groups)
        .map(
          ([key, label]) => {
            const path =
              "templateChecks." + key;

            const checked = count(
              doc.get(path + ".checked") ?? 0,
              total
            );

            const matched = count(
              doc.get(path + ".matched") ?? 0,
              checked
            );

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

      /* INDUSTRY KNOWLEDGE SUMMARY */

      return {
        templates,
        id,
        title: sectors[id],
        total,
        repaired,
        features,

        available:
          catalog.length,

        withoutRepairs:
          total - repaired,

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
