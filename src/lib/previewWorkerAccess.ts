import "server-only";

import type {
  DocumentSnapshot,
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  AccessDenied,
  checkAccount
} from "./productionAccess";

import {
  createHash
} from "node:crypto";

import {
  classify,
  type Quote
} from "./quotes";

import {
  safeId
} from "./projectFinance";

/* ==========================================
   STOCKAI CORE
   WEBSITE PREVIEW WORKER AUTHORISATION
   ========================================== */

const fingerprint = (value: string) =>
  createHash("sha256")
    .update(value)
    .digest("hex");

/* ==========================================
   IDENTIFY PRE-PAYMENT WEBSITE PREVIEWS
   ========================================== */

export function isPreviewJob(
  job: DocumentSnapshot
) {
  return (
    job.get("previewDigest") !== undefined ||
    job.get("previewExpires") !== undefined
  );
}

/* ==========================================
   VERIFY ACTIVE WORKER AUTHORISATION
   ========================================== */

export async function checkPreviewWorker(
  db: Firestore,
  tx: Transaction,
  job: DocumentSnapshot
) {
  return validate(
    db,
    tx,
    job,
    "queued"
  );
}

/* ==========================================
   AUTOMATIC WEBSITE PREVIEW ACTIVATION
   ========================================== */

export async function activatePreview(
  db: Firestore,
  uid: string,
  id: string,
  version: number,
  digest: string
) {
  if (
    !safeId(uid) ||
    !/^brief-[a-f0-9]{64}$/.test(id)
  ) {
    throw new AccessDenied();
  }

  const ref = db.doc(
    "coreBuildJobs/" + id
  );

  const permit = db.doc(
    "coreWebsitePreviewPermits/" + id
  );

  return db.runTransaction(async (tx) => {
    const job = await tx.get(ref);

    const status = job.get("status");

    const first = status === "held";

    /* Verify customer and preview identity */

    if (
      job.get("scope.owner") !== uid ||

      job.get("previewDigest") !== digest ||

      (
        !first &&
        ![
          "queued",
          "running",
          "completed"
        ].includes(status)
      )
    ) {
      throw new AccessDenied();
    }

    /* Only untouched preview reservations
       may enter the automatic build queue. */

    if (
      first &&
      (
        job.get("stage") !==
          "Awaiting preview worker authorisation" ||

        job.get("attempts") !== 0 ||

        job.get("progress") !== 0 ||

        job.get("tokens") !== 0 ||

        job.get("costCents") !== 0 ||

        job.get("retryable") !== false ||

        job.get("token") != null ||

        job.get("active") != null ||

        job.get("workflow") != null
      )
    ) {
      throw new AccessDenied();
    }

    /* Revalidate the complete reservation,
       quotation, pricing and customer rights. */

    const checked = await validate(
      db,
      tx,
      job,
      first ? "reserved" : "queued"
    );

    const now = Date.now();

    if (
      checked.terms.version !== version ||
      checked.expires <= now
    ) {
      throw new AccessDenied();
    }

    /* Activate the reservation and build job
       together in one Firestore transaction. */

    if (first) {
      tx.update(permit, {
        state: "queued",
        queuedAt: now
      });

      tx.update(ref, {
        status: "queued",
        stage: "Website preview queued",
        updated: now
      });
    }

    /* Repeated requests return the existing
       build state without restarting work. */

    return {
      id,

      project: checked.project,

      state: "queued",

      jobStatus: first
        ? "queued"
        : status,

      expires: checked.expires
    };
  });
}

/* ==========================================
   COMPLETE PREVIEW VALIDATION
   ========================================== */

async function validate(
  db: Firestore,
  tx: Transaction,
  job: DocumentSnapshot,
  expected: "reserved" | "queued"
) {
  const id = job.id;

  const scope = job.get("scope");

  const uid = scope?.owner;

  const project = scope?.project;

  const digest = job.get("previewDigest");

  const expires = job.get("previewExpires");

  /* ========================================
     VERIFY WEBSITE BUILD IDENTITY
     ======================================== */

  if (
    !safeId(uid) ||

    uid === process.env.CORE_TEST_CUSTOMER_UID ||

    !/^brief-[a-f0-9]{64}$/.test(id) ||

    job.get("engine") !== "website" ||

    typeof digest !== "string" ||

    !/^[a-f0-9]{64}$/.test(digest) ||

    !Number.isSafeInteger(expires) ||

    expires <= Date.now() ||

    project !==
      "project-" +
        fingerprint(
          JSON.stringify([
            uid,
            id,
            "live"
          ])
        ) ||

    scope.quoteId !== id ||

    scope.mode !== "live" ||

    scope.delivery !== "demo" ||

    scope.voice !== true ||

    scope.assistant !== true ||

    job.get("finance") !== null
  ) {
    throw new AccessDenied();
  }

  /* ========================================
     VALIDATE CUSTOMER ACCOUNT
     ======================================== */

  await checkAccount(
    db,
    tx,
    uid
  );

  const [
    permit,
    slot,
    link,
    agreement,
    purchase,
    flags,
    platform
  ] = await tx.getAll(
    db.doc(
      "coreWebsitePreviewPermits/" + id
    ),

    db.doc(
      "coreWebsitePreviewSlots/" + uid
    ),

    db.doc(
      "coreDemoRequests/" + id
    ),

    db.doc(
      "coreAgreements/" + id
    ),

    db.doc(
      "appBuilderPurchases/" + project
    ),

    db.doc("settings/coreEngines"),

    db.doc("settings/platform")
  );

  const t = permit.get("terms");

  const version = permit.get("version");

  const hash = permit.get("fingerprint");

  /* ========================================
     VERIFY RESERVATION AND PLATFORM STATUS
     ======================================== */

  if (
    agreement.exists ||

    purchase.exists ||

    !platform.exists ||

    platform.get("maintenance") === true ||

    platform.get("demosPaused") === true ||

    flags.get("core") !== true ||

    flags.get("website") !== true ||

    permit.get("id") !== id ||

    permit.get("owner") !== uid ||

    permit.get("project") !== project ||

    permit.get("engine") !== "website" ||

    permit.get("delivery") !== "demo" ||

    permit.get("state") !== expected ||

    permit.get("digest") !== digest ||

    permit.get("expires") !== expires ||

    slot.get("id") !== id ||

    slot.get("owner") !== uid ||

    slot.get("expires") !== expires ||

    link.get("owner") !== uid ||

    link.get("project") !== project ||

    link.get("mode") !== "live" ||

    link.get("brief") !== scope.brief ||

    t?.id !== id ||

    t.digest !== digest ||

    t.version !== version ||

    t.engine !== "website" ||

    t.mode !== "live" ||

    t.currency !== "ZAR" ||

    !Array.isArray(t.finance) ||

    t.finance.length ||

    link.get("finance") != null ||

    !Number.isSafeInteger(version) ||

    version < 1 ||

    !hash ||

    id !==
      "brief-" +
        fingerprint(
          JSON.stringify([
            uid,
            version,
            hash
          ])
        )
  ) {
    throw new AccessDenied();
  }

  /* ========================================
     RETRIEVE CONFIRMED CUSTOMER BRIEF
     ======================================== */

  const source = db.doc(
    "customers/" +
      uid +
      "/interviews/scope"
  );

  const [
    head,
    brief,
    quote,
    ticket,
    rights
  ] = await tx.getAll(
    source,

    source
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
  );

  const q = quote.data() as
    | Quote
    | undefined;

  const d = q?.decision;

  const owner = process.env.STOCKAI_OWNER_UID;

  /* ========================================
     VERIFY AUTOMATIC OR OWNER APPROVAL
     ======================================== */

  const approved =
    q &&
    (
      (
        q.status === "automatic" &&
        !d &&
        classify(q, q.threshold) === "automatic"
      ) ||

      (
        q.status === "approved" &&
        owner &&
        d?.actor === owner
      )
    );

  /* ========================================
     VERIFY BRIEF AND QUOTATION INTEGRITY
     ======================================== */

  if (
    !q ||

    !approved ||

    q.customer !== uid ||

    q.engine !== "website" ||

    head.get("latest") !== version ||

    head.get("fingerprint") !== hash ||

    brief.get("owner") !== uid ||

    brief.get("fingerprint") !== hash ||

    brief.get("status") !==
      "Customer confirmed" ||

    brief.get("scope") !== t.scope ||

    brief.get("answers.engine") !== "website" ||

    brief.get("pending")?.length !== 0 ||

    quote.get("briefVersion") !== version ||

    quote.get("briefFingerprint") !== hash ||

    quote.get("currency") !== "ZAR" ||

    ticket.get("status") !== "priced" ||

    ticket.get("customer") !== uid ||

    ticket.get("quoteId") !== id ||

    ticket.get("fingerprint") !== hash ||

    ticket.get("assessment.verified") !== true ||

    ticket.get("assessment.fingerprint") !== hash ||

    ticket.get("assessment.pages") !== t.pages ||

    ticket.get("assessment.domain") !== t.domain ||

    scope.brief !==
      t.scope +
        "\nConfirmed website: " +
        t.pages +
        " pages, domain: " +
        t.domain
  ) {
    throw new AccessDenied();
  }

  /* ========================================
     VERIFY CUSTOMER OWNERSHIP RIGHTS
     ======================================== */

  const r = rights.data();

  if (
    !r ||

    r.owner !== uid ||

    r.version !== version ||

    r.fingerprint !== hash ||

    r.kind !== t.rights?.kind ||

    r.fee !== t.rights.fee ||

    r.at !== t.rights.declaredAt ||

    r.detail !== t.rights.detail ||

    r.monthly !== t.monthly ||

    r.base + r.fee !== t.price ||

    (
      r.kind === "standard"
        ? (
            r.state !== "cleared" ||

            r.fee !== 0 ||

            (r.share === true) !== t.rights.share
          )
        : (
            ![
              "restricted",
              "exclusive"
            ].includes(r.kind) ||

            r.state !== "approved" ||

            !owner ||

            r.actor !== owner ||

            r.share !== false ||

            !d ||

            d.at !== r.decidedAt
          )
    )
  ) {
    throw new AccessDenied();
  }

  /* ========================================
     VERIFY FINAL PROJECT PRICING
     ======================================== */

  const prices =
    d?.prices ??
    q.lines.map((l) => l.price);

  const subtotal = prices.reduce(
    (sum, price) => sum + price,
    0
  );

  const pricing = job.get("pricing");

  if (
    !Array.isArray(t.lines) ||

    t.lines.length !== q.lines.length ||

    prices.length !== q.lines.length ||

    q.lines.some(
      (l, i) =>
        l.label !== t.lines[i]?.label ||
        prices[i] !== t.lines[i]?.price
    ) ||

    (d?.total ?? subtotal) !== t.price ||

    (d?.monthly ?? q.monthly) !== t.monthly ||

    pricing?.currency !== "ZAR" ||

    pricing.total !== t.price ||

    pricing.monthly !== t.monthly ||

    pricing.subtotal !== subtotal ||

    pricing.adjustment !==
      t.price - subtotal ||

    JSON.stringify(pricing.prices) !==
      JSON.stringify(prices) ||

    expires <= Date.now()
  ) {
    throw new AccessDenied();
  }

  /* ========================================
     RETURN VERIFIED PREVIEW AUTHORITY
     ======================================== */

  return {
    terms: t,

    fingerprint: hash,

    expires,

    owner: uid,

    project
  };
}
