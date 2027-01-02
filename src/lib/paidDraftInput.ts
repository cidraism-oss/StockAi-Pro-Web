import "server-only";

import {
  orderedPlan
} from "./paidRecords";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  digest,
  fingerprint
} from "./knowledgePrivacy";

import {
  inspect
} from "./buildGuard";

import {
  paidSource
} from "./paidRevisionSource";

import {
  paidScope
} from "./paidRevisionScope";

import {
  liveQuote
} from "./liveRevisionQuote";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   VERIFIED PAID REVISION INPUT
   ========================================== */

export async function draftInput(
  db: Firestore,

  tx: Transaction,

  key: string,

  stage:
    | "scoped"
    | "drafted" = "scoped"
) {
  if (!fingerprint(key)) {
    throw Error();
  }

  const queue = db.doc(
    "revisionPlanningQueue/" +
    key
  );

  /* ========================================
     LOAD DEVELOPMENT AUTHORITY
     ======================================== */

  const [
    job,

    plan,

    policy,

    flags
  ] = await tx.getAll(
    queue,

    db.doc(
      "paidRevisionPlans/" +
      key
    ),

    db.doc(
      "settings/buildGuard"
    ),

    db.doc(
      "settings/coreEngines"
    )
  );

  const raw =
    plan.data();

  if (
    !raw ||

    job.get("state") !== stage ||

    job.get("executionAuthorised") !==
      false ||

    flags.get("website") !== true ||

    flags.get("core") !== true
  ) {
    throw Error();
  }

  /* ========================================
     RECONSTRUCT CONSISTENT PLAN RECORD
     ======================================== */

  const planDigest =
    raw.planDigest;

  const p =
    orderedPlan(raw);

  const {
    owner,

    project,

    review,

    requestId,

    source,

    invoiceNumber
  } = p;

  if (
    digest(p) !== planDigest ||

    job.get("planDigest") !==
      planDigest ||

    p.key !== key ||

    p.state !== "scoped" ||

    p.executionAuthorised !== false ||

    p.deploymentAuthorised !== false ||

    requestId !==
      digest([
        owner,

        project,

        review
      ])
  ) {
    throw Error(
      "Plan changed"
    );
  }

  const reference =
    "stockai-revision-" + key;

  /* ========================================
     VERIFY CUSTOMER PAYMENT AND INVOICE
     ======================================== */

  const [
    row,

    payment,

    invoice,

    agreement
  ] = await tx.getAll(
    db.doc(
      "liveRevisionRequests/" +
      requestId
    ),

    db.doc(
      "payments/" +
      reference
    ),

    db.doc(
      "revisionInvoices/" +
      key
    ),

    db.doc(
      "coreAgreements/" +
      p.job
    )
  );

  const r =
    row.data();

  const rules =
    policy.get("rules") ?? [];

  if (
    !r ||

    r.key !== key ||

    r.owner !== owner ||

    r.project !== project ||

    r.review !== review ||

    r.job !== p.job ||

    r.reference !== reference ||

    r.state !== "paid" ||

    r.paymentStatus !== "verified" ||

    r.executionAuthorised !== false ||

    r.invoiceNumber !== invoiceNumber ||

    invoice.get("number") !==
      invoiceNumber ||

    invoice.get("owner") !== owner ||

    invoice.get("reference") !==
      reference ||

    payment.get("customerId") !== owner ||

    payment.get("project") !== project ||

    payment.get("status") !== "success" ||

    payment.get("mode") !== "live" ||

    payment.get("currency") !== "ZAR" ||

    payment.get("productType") !==
      "website-revision"
  ) {
    throw Error();
  }

  /* ========================================
     REGENERATE CUSTOMER QUOTATION
     ======================================== */

  const q = liveQuote(
    agreement.get("terms.pages"),

    r.quote.pages,

    r.quote.note
  );

  if (
    q.totalCents !==
      payment.get("amountCents") ||

    q.totalCents !==
      invoice.get("total") ||

    digest([
      owner,

      project,

      review,

      p.job,

      source,

      r.version,

      q
    ]) !== key ||

    digest(q.note) !==
      p.noteDigest ||

    digest(rules) !==
      p.policyDigest ||

    inspect(
      q.note,

      rules
    ).action !== "allow"
  ) {
    throw Error(
      "Scope changed"
    );
  }

  /* ========================================
     VERIFY EXISTING PRODUCTION SOURCE
     ======================================== */

  const verified =
    await paidSource(
      db,

      tx,

      p
    );

  const scope =
    paidScope(
      q.pages,

      q.note,

      verified.entries
    );

  if (
    scope.state !== "scoped" ||

    digest(scope.targets) !==
      digest(p.targets) ||

    verified.productionDigest !==
      p.productionDigest ||

    verified.receipt !==
      p.receipt
  ) {
    throw Error();
  }

  /* ========================================
     RECONSTRUCT WEBSITE SOURCE FILES
     ======================================== */

  const ref = db.doc(
    "coreWebsiteProductionSources/" +
    review
  );

  const count = (
    await tx.get(ref)
  ).get("count");

  const chunks = await tx.getAll(
    ...Array.from(
      {
        length: count
      },

      (_, i) =>
        ref
          .collection("chunks")
          .doc(String(i))
    )
  );

  const bytes = Buffer.concat(
    chunks.map(
      c => c.get("data")
    )
  );

  let offset = 0;

  const files =
    new Map<string, string>();

  for (const entry of verified.entries) {
    files.set(
      entry.path,

      bytes
        .subarray(
          offset,

          offset + entry.size
        )
        .toString("utf8")
    );

    offset += entry.size;
  }

  /* ========================================
     RETURN VERIFIED DEVELOPMENT INPUT
     ======================================== */

  return {
    queue,

    planDigest,

    plan:
      p,

    base:
      (
        await tx.get(ref)
      ).get("base"),

    files,

    targets:
      scope.targets,

    note:
      q.note,

    rules,

    external:
      flags.get("externalAI") === true &&

      flags.get("independentOnly") !== true &&

      flags.get("paidRevisionAI") === true
  };
}
