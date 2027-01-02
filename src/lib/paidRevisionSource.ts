import "server-only";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  productionAccess,
  verifiedRelease
} from "./productionAccess";

import {
  verifySource
} from "./releaseSource.mjs";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   PAID REVISION SOURCE VERIFICATION
   ========================================== */

export async function paidSource(
  db: Firestore,

  tx: Transaction,

  q: Record<string, any>
) {
  const {
    owner,

    project,

    review,

    job,

    source
  } = q;

  /* ========================================
     VERIFY PRODUCTION WEBSITE ACCESS
     ======================================== */

  const {
    root
  } = await productionAccess(
    db,

    tx,

    owner,

    owner,

    project,

    "settings",

    ""
  );

  /* ========================================
     VERIFY CURRENT APPROVED RELEASE
     ======================================== */

  const plan =
    await verifiedRelease(
      db,

      tx,

      await tx.get(root),

      owner,

      project
    );

  if (
    !plan ||

    plan.get("reviewId") !== review ||

    plan.get("job") !== job ||

    !source ||

    plan.get("sourceDigest") !== source
  ) {
    throw Error(
      "Release changed"
    );
  }

  /* ========================================
     LOAD PRODUCTION SOURCE MANIFEST
     ======================================== */

  const ref = db.doc(
    "coreWebsiteProductionSources/" +
    review
  );

  const s = (
    await tx.get(ref)
  ).data();

  /* ========================================
     VERIFY PRODUCTION SOURCE OWNERSHIP
     ======================================== */

  if (
    !s ||

    s.format !==
      "production-source-v1" ||

    s.mode !== "live" ||

    s.owner !== owner ||

    s.project !== project ||

    s.reviewId !== review ||

    s.job !== job ||

    s.sourceDigest !== source ||

    s.receipt !==
      plan.get("receipt") ||

    s.databaseSchemaId !==
      plan.get("databaseSchemaId") ||

    !Number.isInteger(s.count) ||

    s.count < 1 ||

    s.count > 20
  ) {
    throw Error(
      "Source unavailable"
    );
  }

  /* ========================================
     RETRIEVE ALL PRODUCTION SOURCE CHUNKS
     ======================================== */

  const chunks = await tx.getAll(
    ...Array.from(
      {
        length:
          s.count
      },

      (_, i) =>
        ref
          .collection("chunks")
          .doc(String(i))
    )
  );

  /* ========================================
     VALIDATE FILES AND COMPLETE PACKAGE
     ======================================== */

  const entries = verifySource(
    s,

    chunks.map(
      c => c.get("data")
    ),

    true
  );

  /* ========================================
     RETURN VERIFIED SOURCE INFORMATION
     ======================================== */

  return {
    entries,

    productionDigest:
      s.digest,

    receipt:
      s.receipt
  };
}
