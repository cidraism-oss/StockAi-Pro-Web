import "server-only";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  AccessDenied,
  checkAccount
} from "./productionAccess";

import {
  Blocked,
  fingerprint
} from "./uploadShield";

import {
  safeId
} from "./projectFinance";

/* ==========================================
   STOCKAI-PRO
   PRE-PAYMENT WEBSITE PREVIEW PERMISSIONS
   ========================================== */

/* UNPAID PREVIEW RESERVATION PERIOD */

const lifetime =
  24 * 60 * 60 * 1000;

/* ==========================================
   IDENTIFY ORIGINAL WEBSITE BRIEF
   ========================================== */

export function previewSources(
  db: Firestore,

  uid: string,

  id: string,

  version: number
) {
  if (
    !safeId(uid) ||

    typeof id !== "string" ||

    !/^brief-[a-f0-9]{64}$/.test(id) ||

    !Number.isSafeInteger(version) ||

    version < 1
  ) {
    throw new Blocked(
      "Invalid website brief."
    );
  }

  const head = db.doc(
    "customers/" +
    uid +
    "/interviews/scope"
  );

  return [
    head,

    head
      .collection("versions")
      .doc(String(version)),

    db.doc(
      "coreQuotes/" + id
    ),

    db.doc(
      "corePricingRequests/" + id
    ),

    db.doc(
      "coreRights/" + id
    )
  ];
}

/* ==========================================
   RESERVE AUTHORISED WEBSITE PREVIEW
   ========================================== */

export async function reservePreview(
  db: Firestore,

  tx: Transaction,

  uid: string,

  id: string,

  version: number,

  digest: string,

  before: FirebaseFirestore.DocumentSnapshot[]
) {
  const sources = previewSources(
    db,
    uid,
    id,
    version
  );

  /* VERIFY QUOTATION IDENTITY */

  if (
    typeof digest !== "string" ||

    !/^[a-f0-9]{64}$/.test(digest) ||

    uid === process.env.CORE_TEST_CUSTOMER_UID
  ) {
    throw new AccessDenied();
  }

  /* VERIFY ACTIVE CUSTOMER ACCOUNT */

  await checkAccount(
    db,
    tx,
    uid
  );

  /* IDENTIFY PREVIEW RECORDS */

  const permit = db.doc(
    "coreWebsitePreviewPermits/" +
    id
  );

  const slot = db.doc(
    "coreWebsitePreviewSlots/" +
    uid
  );

  const [
    platform,

    flags,

    agreement,

    prior,

    active,

    job
  ] = await tx.getAll(
    db.doc(
      "settings/platform"
    ),

    db.doc(
      "settings/coreEngines"
    ),

    db.doc(
      "coreAgreements/" + id
    ),

    permit,

    slot,

    db.doc(
      "coreBuildJobs/" + id
    )
  );

  /* ========================================
     VERIFY PLATFORM AVAILABILITY
     ======================================== */

  if (
    !platform.exists ||

    platform.get(
      "maintenance"
    ) === true ||

    platform.get(
      "demosPaused"
    ) === true ||

    flags.get("core") !== true ||

    flags.get("website") !== true
  ) {
    throw new Blocked(
      "Website previews are paused.",
      503
    );
  }

  /* ========================================
     VERIFY SOURCE DOCUMENT CONSISTENCY
     ======================================== */

  const docs = await tx.getAll(
    ...sources
  );

  if (
    docs.some(
      (d, i) =>
        !d.exists ||

        d.ref.path !==
          before[i]?.ref.path ||

        !before[i].updateTime?.isEqual(
          d.updateTime!
        )
    )
  ) {
    throw new Blocked(
      "Brief or quotation changed. Refresh before continuing.",
      409
    );
  }

  const [
    head,

    brief,

    quote,

    ticket,

    rights
  ] = docs;

  const hash =
    head.get("fingerprint");

  /* ========================================
     VERIFY CUSTOMER BRIEF AND QUOTATION
     ======================================== */

  if (
    head.get("latest") !== version ||

    !hash ||

    id !==
      "brief-" +
      fingerprint(
        JSON.stringify([
          uid,
          version,
          hash
        ])
      ) ||

    brief.get("owner") !== uid ||

    brief.get("status") !==
      "Customer confirmed" ||

    brief.get("fingerprint") !== hash ||

    brief.get("answers.engine") !==
      "website" ||

    quote.get("customer") !== uid ||

    quote.get("engine") !==
      "website" ||

    quote.get("briefFingerprint") !==
      hash ||

    quote.get("briefVersion") !==
      version ||

    ticket.get("customer") !== uid ||

    ticket.get("status") !==
      "priced" ||

    rights.get("owner") !== uid ||

    rights.get("fingerprint") !== hash
  ) {
    throw new AccessDenied();
  }

  /* ========================================
     PREVENT DUPLICATE COMMERCIAL AGREEMENTS
     ======================================== */

  if (agreement.exists) {
    throw new Blocked(
      "This quote already has an agreement.",
      409
    );
  }

  const now = Date.now();

  /* MATCH EXISTING PROJECT IDENTIFIER RULES */

  const project =
    "project-" +
    fingerprint(
      JSON.stringify([
        uid,
        id,
        "live"
      ])
    );

  /* ========================================
     RETURN EXISTING PREVIEW RESERVATION
     ======================================== */

  if (prior.exists) {
    if (
      prior.get("owner") !== uid ||

      prior.get("project") !== project ||

      prior.get("digest") !== digest ||

      prior.get("delivery") !==
        "demo" ||

      ![
        "reserved",
        "queued",
        "ready"
      ].includes(
        prior.get("state")
      ) ||

      !Number.isSafeInteger(
        prior.get("expires")
      ) ||

      prior.get("expires") <= now
    ) {
      throw new Blocked(
        "This preview needs review before another build.",
        409
      );
    }

    return {
      id,

      project,

      state:
        prior.get("state"),

      expires:
        prior.get("expires")
    };
  }

  /* ========================================
     PREVENT DUPLICATE DEVELOPMENT JOBS
     ======================================== */

  if (job.exists) {
    throw new Blocked(
      "A build already exists for this brief.",
      409
    );
  }

  /* ========================================
     CONTROL UNPAID PREVIEW USAGE
     ======================================== */

  if (
    active.exists &&

    (
      !Number.isSafeInteger(
        active.get("expires")
      ) ||

      active.get("expires") > now
    )
  ) {
    throw new Blocked(
      "An unpaid preview is already reserved for this account.",
      409
    );
  }

  const expires =
    now + lifetime;

  /* ========================================
     CREATE PREVIEW AUTHORISATION
     ======================================== */

  tx.create(
    permit,

    {
      id,

      owner: uid,

      project,

      digest,

      version,

      fingerprint: hash,

      engine: "website",

      delivery: "demo",

      state: "reserved",

      createdAt: now,

      expires
    }
  );

  /* REGISTER CUSTOMER PREVIEW ALLOCATION */

  tx.set(
    slot,

    {
      owner: uid,

      id,

      expires
    }
  );

  /* RETURN PREVIEW RESERVATION */

  return {
    id,

    project,

    state: "reserved",

    expires
  };
}
