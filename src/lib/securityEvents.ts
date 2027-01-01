import "server-only";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import type {
  Area,
  Policy
} from "./securityPolicy";

/* ==========================================
   STOCKAI-PRO SECURITY EVENT RECORDING
   ========================================== */

/*
   Record request limit activity through
   the existing Guard and Shield event feed.
*/

export function recordLimit(
  db: Firestore,

  tx: Transaction,

  uid: string,

  area: Area,

  p: Policy,

  at: number
) {
  const ref = db
    .collection(
      "coreGuardEvents"
    )
    .doc();

  /* ========================================
     STORE SECURITY EVENT
     ======================================== */

  tx.create(
    ref,

    {
      /* Authenticated customer identifier. */

      uid,

      /* Event time. */

      at,

      /* Active security configuration. */

      version:
        p.version,

      /* Protected operation category. */

      stage:
        "rate/" + area,

      /* Security decision. */

      action:
        p.mode === "enforce"

          ? "block"

          : "review",

      /* Human-readable incident description. */

      match:
        "Request limit · " +

        p.limits[area] +

        " per minute",

      /* Structured event classification. */

      type:
        "request-limit",

      limit:
        p.limits[area],

      windowMs:
        60000,

      /* Firestore retention timestamp. */

      deleteAt:
        new Date(
          at + 30 * 86400000
        )
    }
  );
}
