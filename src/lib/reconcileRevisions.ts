import "server-only";

import {
  FieldPath,
  type Firestore
} from "firebase-admin/firestore";

import {
  settleRevision
} from "./revisionSettlement";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   REVISION PAYMENT RECONCILIATION
   ========================================== */

export async function reconcileRevisions(
  db: Firestore
) {
  /* ========================================
     LOAD PREVIOUS PROCESSING POSITION
     ======================================== */

  const cursor = db.doc(
    "serviceCursors/revisionPayments"
  );

  const last = (
    await cursor.get()
  ).get("last");

  /* ========================================
     IDENTIFY OUTSTANDING PAYMENTS
     ======================================== */

  let query = db
    .collection(
      "revisionCheckouts"
    )
    .where(
      "state",

      "in",

      [
        "open",
        "initializing"
      ]
    )
    .orderBy(
      FieldPath.documentId()
    );

  if (
    typeof last === "string" &&
    last
  ) {
    query =
      query.startAfter(last);
  }

  /* ========================================
     LOAD BOUNDED PROCESSING BATCH
     ======================================== */

  const page = await query
    .limit(8)
    .get();

  const stop =
    Date.now() + 35000;

  let scanned = 0;

  let paid = 0;

  let held = 0;

  let skipped = 0;

  /* ========================================
     PROCESS OUTSTANDING CHECKOUTS
     ======================================== */

  for (const row of page.docs) {
    if (Date.now() > stop) {
      break;
    }

    scanned++;

    const created =
      row.get("createdAt");

    const owner =
      row.get("owner");

    /* VALIDATE STORED CHECKOUT */

    if (
      !Number.isSafeInteger(created) ||

      typeof owner !== "string" ||

      !owner
    ) {
      held++;

      continue;
    }

    /* ALLOW NEW CHECKOUTS TIME TO COMPLETE */

    if (
      created >
        Date.now() - 60000
    ) {
      skipped++;

      continue;
    }

    /* VERIFY TRANSACTION WITH PAYMENT PROVIDER */

    try {
      await settleRevision(
        db,

        owner,

        row.id
      );

      paid++;
    } catch {
      held++;
    }
  }

  /* ========================================
     DETERMINE NEXT PROCESSING POSITION
     ======================================== */

  const next =
    scanned === page.size &&
    page.size < 8

      ? null

      : page.docs[scanned - 1]?.id ??
        null;

  const result = {
    scanned,

    paid,

    held,

    skipped
  };

  /* ========================================
     SAVE RECONCILIATION PROGRESS
     ======================================== */

  await cursor.set({
    ...result,

    last: next,

    at: Date.now()
  });

  return result;
}
