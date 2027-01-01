import "server-only";

import type {
  Firestore,
  Transaction,
  DocumentData
} from "firebase-admin/firestore";

import {
  cookieToken,
  sessionCookie
} from "./identity";

import {
  Blocked,
  fingerprint
} from "./uploadShield";

import {
  issuePurchase,
  checkPurchase
} from "./purchaseVerification";

/* ==========================================
   STOCKAI-PRO WEBSITE PURCHASE VERIFICATION
   ========================================== */

/*
   Call after identity and approval checks,
   using the transaction's agreement.
*/

export function websiteChallenge(
  req: Request,
  uid: string,
  email: string,
  job: string,
  a: DocumentData
) {
  const session = cookieToken(
    req,
    sessionCookie
  );

  const t = a.terms;

  const r = a.receipt;

  /* ========================================
     VALIDATE ACCEPTED WEBSITE AGREEMENT
     ======================================== */

  if (
    !session ||

    !uid ||

    !email ||

    a.owner !== uid ||

    !/^brief-[a-f0-9]{64}$/.test(job) ||

    typeof a.digest !== "string" ||

    !/^[a-f0-9]{64}$/.test(a.digest) ||

    t?.engine !== "website" ||

    !["live", "test"].includes(t.mode) ||

    t.currency !== "ZAR" ||

    !Number.isSafeInteger(t.price) ||

    t.price <= 0 ||

    r?.mode !== t.mode ||

    r.price !== t.price ||

    !Number.isSafeInteger(t.version) ||

    t.version < 1 ||

    r.version !== t.version ||

    !r.project ||

    a.paymentStatus === "verified"
  ) {
    throw new Blocked(
      "Refresh your accepted website quote.",
      409
    );
  }

  /* ========================================
     BIND VERIFICATION TO EXACT PURCHASE
     ======================================== */

  const binding = fingerprint(
    JSON.stringify([
      "website-payment-v1",

      uid,

      email,

      fingerprint(session),

      job,

      a.digest,

      t.mode,

      t.version,

      t.currency,

      t.price,

      r.project,

      r.acceptedAt,

      a.approval?.receipt,

      a.approval?.round
    ])
  );

  const id = "website-" + binding;

  return {
    /* ======================================
       ISSUE PURCHASE VERIFICATION CODE
       ====================================== */

    issue: (
      db: Firestore,
      tx: Transaction,
      ip: string
    ) =>
      issuePurchase(
        db,
        tx,
        id,
        binding,
        email,
        ip
      ),

    /* ======================================
       VALIDATE AND CONSUME PURCHASE CODE
       ====================================== */

    async consume(
      db: Firestore,
      tx: Transaction,
      code: unknown
    ) {
      const ref = await checkPurchase(
        db,
        tx,
        id,
        binding,
        code
      );

      /*
         Return false so failed attempts
         are committed to Firestore.

         Reject outside the transaction.
      */

      if (!ref) {
        return false;
      }

      /* Prevent successful code reuse. */

      tx.delete(ref);

      return true;
    }
  };
}
