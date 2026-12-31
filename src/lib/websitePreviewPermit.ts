import "server-only";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  description
} from "./domainQuote";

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
   PRE-PAYMENT WEBSITE DEVELOPMENT
   ========================================== */

type PreviewQuote = {
  id: string;

  version: number;

  digest: string;

  engine: string;

  mode: string;

  currency: string;

  scope: string;

  pages: number;

  domain: string;

  registration?:
    import("./domainQuote").Registration;

  price: number;

  monthly: number;

  finance: string[];

  lines: {
    label: string;
    price: number;
  }[];
};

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
   RESERVE AUTHORISED WEBSITE DEVELOPMENT
   ========================================== */

export async function reservePreview(
  db: Firestore,
  tx: Transaction,
  uid: string,
  id: string,
  version: number,
  terms: PreviewQuote,
  before: FirebaseFirestore.DocumentSnapshot[]
) {
  const {
    digest
  } = terms;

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

  /* VERIFY CUSTOMER ACCOUNT */

  await checkAccount(
    db,
    tx,
    uid
  );

  /* ========================================
     IDENTIFY EXISTING PERMISSIONS
     ======================================== */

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
     PLATFORM OPERATING STATUS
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
     PREVENT DUPLICATE AGREEMENTS
     ======================================== */

  if (agreement.exists) {
    throw new Blocked(
      "This quote already has an agreement.",
      409
    );
  }

  const now = Date.now();

  /* MATCH EXISTING PROJECT IDENTIFIER */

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
     VALIDATE SERVER-GENERATED TERMS
     ======================================== */

  if (
    terms.id !== id ||

    terms.version !== version ||

    terms.engine !== "website" ||

    terms.mode !== "live" ||

    terms.currency !== "ZAR" ||

    typeof terms.scope !== "string" ||

    !terms.scope.trim() ||

    terms.scope !== brief.get("scope") ||

    !Number.isSafeInteger(terms.pages) ||

    terms.pages < 1 ||

    ![
      "existing",
      "subdomain"
    ].includes(terms.domain) ||

    !Array.isArray(terms.finance) ||

    !terms.finance.every(
      f => typeof f === "string"
    ) ||

    !Array.isArray(terms.lines) ||

    !terms.lines.length ||

    terms.lines.some(
      l =>
        typeof l?.label !== "string"
    )
  ) {
    throw new Blocked(
      "Website quote requires review.",
      409
    );
  }

  /* ========================================
     VERIFY COMMERCIAL AMOUNTS
     ======================================== */

  if (
    terms.registration ||
    quote.get("registration")
  ) {
    const q = terms.registration;

    const saved =
      quote.get("registration");

    if (
      !q ||

      !saved ||

      terms.domain !== "existing" ||

      q.host !== saved.host ||

      q.price !== saved.price ||

      q.version !== saved.version ||

      q.renewal !== saved.renewal ||

      !terms.lines.some(
        l =>
          l.label === description(q) &&
          l.price === q.price
      )
    ) {
      throw new Blocked(
        "Domain quote changed. Refresh the preview.",
        409
      );
    }
  }

  const prices = terms.lines.map(
    l => l.price
  );

  const subtotal = prices.reduce(
    (sum, n) => sum + n,
    0
  );

  if (
    ![
      ...prices,
      subtotal,
      terms.price,
      terms.monthly
    ].every(
      n =>
        Number.isSafeInteger(n) &&
        n >= 0
    )
  ) {
    throw new Blocked(
      "Invalid quote amounts.",
      409
    );
  }

  /* ========================================
     PREPARE CONFIRMED DEVELOPMENT BRIEF
     ======================================== */

  const text =
    terms.scope +
    "\nConfirmed website: " +
    terms.pages +
    " pages, domain: " +
    terms.domain;

  if (text.length > 12000) {
    throw new Blocked(
      "Shorten the build brief.",
      409
    );
  }

  /* ========================================
     IDENTIFY EXISTING DEVELOPMENT REQUEST
     ======================================== */

  const link = db.doc(
    "coreDemoRequests/" + id
  );

  const [
    request,
    purchase
  ] = await tx.getAll(
    link,

    db.doc(
      "appBuilderPurchases/" +
      project
    )
  );

  /* PREVENT DUPLICATE PURCHASE RECORDS */

  if (purchase.exists) {
    throw new Blocked(
      "This project already has a purchase record.",
      409
    );
  }

  /* ========================================
     VERIFY EXISTING PREVIEW AUTHORISATION
     ======================================== */

  const expires =
    prior.exists
      ? prior.get("expires")
      : now + lifetime;

  if (prior.exists) {
    if (
      prior.get("owner") !== uid ||

      prior.get("project") !== project ||

      prior.get("digest") !== digest ||

      prior.get("delivery") !==
        "demo" ||

      prior.get("version") !== version ||

      prior.get("fingerprint") !== hash ||

      prior.get("engine") !==
        "website" ||

      prior.get("id") !== id ||

      ![
        "reserved",
        "queued",
        "ready"
      ].includes(
        prior.get("state")
      ) ||

      !Number.isSafeInteger(expires) ||

      expires <= now ||

      active.get("owner") !== uid ||

      active.get("id") !== id ||

      active.get("expires") !== expires
    ) {
      throw new Blocked(
        "Preview reservation expired or changed.",
        409
      );
    }
  } else if (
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

  /* ========================================
     PREVENT DUPLICATE DEVELOPMENT JOBS
     ======================================== */

  if (
    job.exists ||
    request.exists
  ) {
    if (
      !prior.exists ||

      !job.exists ||

      !request.exists ||

      job.get("engine") !== "website" ||

      job.get("scope.owner") !== uid ||

      job.get("scope.project") !== project ||

      job.get("scope.quoteId") !== id ||

      job.get("scope.delivery") !==
        "demo" ||

      job.get("scope.mode") !==
        "live" ||

      job.get("scope.brief") !== text ||

      job.get("previewDigest") !==
        digest ||

      request.get("owner") !== uid ||

      request.get("project") !==
        project ||

      request.get("mode") !== "live" ||

      request.get("brief") !== text
    ) {
      throw new Blocked(
        "Existing build requires review.",
        409
      );
    }

    return {
      id,

      project,

      state:
        prior.get("state"),

      jobStatus:
        job.get("status"),

      expires
    };
  }

  if (
    prior.exists &&
    prior.get("state") !== "reserved"
  ) {
    throw new Blocked(
      "Preview job requires recovery.",
      409
    );
  }

  /* ========================================
     CREATE DEMONSTRATION SCOPE
     ======================================== */

  const scope = {
    owner: uid,

    project,

    mode: "live",

    brief: text
  };

  /* ========================================
     CREATE OR UPDATE PREVIEW PERMISSION
     ======================================== */

  if (!prior.exists) {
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

        expires,

        terms
      }
    );

    tx.set(
      slot,
      {
        owner: uid,

        id,

        expires
      }
    );
  } else {
    tx.update(
      permit,
      {
        terms
      }
    );
  }

  /* ========================================
     CREATE DEMONSTRATION REQUEST
     ======================================== */

  tx.create(
    link,
    {
      ...scope,

      ...(
        terms.finance.length
          ? {
              finance: {
                version: 1,

                selected:
                  terms.finance
              }
            }
          : {}
      )
    }
  );

  /* ========================================
     CREATE PRELIMINARY CORE BUILD JOB
     ======================================== */

  tx.create(
    db.doc(
      "coreBuildJobs/" + id
    ),
    {
      engine: "website",

      /*
        The worker authorisation upgrade
        will release eligible preview jobs.
      */

      status: "held",

      progress: 0,

      stage:
        "Awaiting preview worker authorisation",

      attempts: 0,

      tokens: 0,

      costCents: 0,

      updated: now,

      retryable: false,

      previewDigest: digest,

      previewExpires: expires,

      /* CUSTOMER DEVELOPMENT SCOPE */

      scope: {
        ...scope,

        quoteId: id,

        delivery: "demo",

        assistant: true,

        voice: true
      },

      /* ORIGINAL APPROVED QUOTATION */

      pricing: {
        prices,

        subtotal,

        total:
          terms.price,

        adjustment:
          terms.price - subtotal,

        monthly:
          terms.monthly,

        currency:
          "ZAR"
      },

      /*
        Financial requirements remain
        recorded in the preview request.
        Live financial records must not
        be provisioned by an unpaid preview.
      */

      finance: null
    }
  );

  /* ========================================
     RETURN PRELIMINARY BUILD INFORMATION
     ======================================== */

  return {
    id,

    project,

    state: "reserved",

    jobStatus: "held",

    expires
  };
}
