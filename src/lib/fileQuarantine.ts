import "server-only";

import type {
  Firestore,

  Transaction
} from "firebase-admin/firestore";

import {
  Blocked,

  fingerprint
} from "./uploadShield";

import {
  policy
} from "./securityPolicy";

import {
  scanFile,

  type Verdict
} from "./malwareScanner";

/* ==========================================
   STOCKAI-PRO FILE QUARANTINE SERVICE
   ========================================== */

type Area =
  | "catalogue"
  | "bank";

export type Inspection = {
  area:
    Area;

  digest:
    string;

  verdict:
    Verdict;
};

/* ==========================================
   FINAL FILE RELEASE AUTHORISATION
   ========================================== */

export async function checkRelease(
  db: Firestore,

  tx: Transaction,

  item: Inspection
) {
  const [
    cfg,
    hold
  ] = await tx.getAll(
    db.doc(
      "settings/websiteSecurity"
    ),

    db.doc(
      "shieldQuarantine/" +

      item.area +

      "-" +

      item.digest
    )
  );

  /*
     Prevent a previously scanned file from
     being saved after a quarantine decision.
  */

  if (
    hold.exists ||

    item.verdict === "threat"
  ) {
    throw new Blocked(
      "File held for review.",

      422
    );
  }

  const required = policy(
    cfg.data()
  ).requireScan;

  /* ========================================
     ENFORCE MANDATORY FILE INSPECTION
     ======================================== */

  if (
    item.verdict !== "clean" &&

    (
      required ||

      item.verdict !== "disabled"
    )
  ) {
    throw new Blocked(
      "Scanning unavailable. Upload again later.",

      503
    );
  }
}

/* ==========================================
   INSPECT NEW CUSTOMER UPLOAD
   ========================================== */

export async function inspectFile(
  db: Firestore,

  actor: string,

  area: Area,

  bytes: Buffer
): Promise<Inspection> {
  /* Generate the original file fingerprint. */

  const digest =
    fingerprint(bytes);

  const ref = db.doc(
    "shieldQuarantine/" +

    area +

    "-" +

    digest
  );

  /* ========================================
     CHECK EXISTING SECURITY RESTRICTIONS
     ======================================== */

  const [
    cfg,
    hold
  ] = await db.getAll(
    db.doc(
      "settings/websiteSecurity"
    ),

    ref
  );

  if (hold.exists) {
    throw new Blocked(
      "File held for review.",

      422
    );
  }

  const required = policy(
    cfg.data()
  ).requireScan;

  /* ========================================
     SUBMIT FILE FOR MALWARE INSPECTION
     ======================================== */

  const verdict =
    await scanFile(bytes);

  if (
    verdict === "clean" ||

    (
      !required &&

      verdict === "disabled"
    )
  ) {
    return {
      area,

      digest,

      verdict
    };
  }

  /* ========================================
     PREPARE SECURITY INCIDENT
     ======================================== */

  const threat =
    verdict === "threat";

  const event = {
    actor,

    area,

    digest,

    decision:
      "blocked",

    at:
      Date.now(),

    reason:
      threat

        ? "Scanner flagged this file"

        : "Scanner unavailable"
  };

  /* ========================================
     RECORD SECURITY EVENT AND QUARANTINE
     ======================================== */

  await db.runTransaction(
    async tx => {
      const old =
        await tx.get(ref);

      /*
         Permanently hold the fingerprint
         only when the scanner reports a threat.

         Temporary scanner outages should not
         permanently blacklist clean files.
      */

      if (
        threat &&
        !old.exists
      ) {
        tx.create(
          ref,

          event
        );
      }

      tx.create(
        db
          .collection(
            "shieldUploadEvents"
          )
          .doc(),

        event
      );
    }
  );

  /* ========================================
     REJECT UNSAFE OR UNAVAILABLE UPLOAD
     ======================================== */

  throw new Blocked(
    threat

      ? "File held for review."

      : "Scanning unavailable. Upload again later.",

    threat
      ? 422
      : 503
  );
}
