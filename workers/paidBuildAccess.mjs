import {
  orderedDraft,

  orderedPlan,

  checkAnswer
} from "../src/lib/paidRecords.ts";

import {
  liveQuote
} from "../src/lib/liveRevisionQuote.ts";

import {
  paidScope
} from "../src/lib/paidRevisionScope.ts";

import {
  compareFiles,

  digest,

  unpack
} from "./paidCandidate.mjs";

async function files(
  tx,

  row
) {
  const n =
    row.get("count");

  if (
    !Number.isInteger(n) ||

    n < 1 ||

    n > 20
  ) {
    throw Error("Invalid package");
  }

  const chunks =
    await tx.getAll(
      ...Array.from(
        {
          length: n
        },

        (_, i) =>
          row.ref
            .collection("chunks")
            .doc(String(i))
      )
    );

  return unpack(
    row.data(),

    chunks.map(
      c => c.get("data")
    )
  );
}

export async function buildAccess(
  db,

  tx,

  row,

  api
) {
  const key =
    row.id;

  const c =
    row.data();

  if (
    !/^[a-f0-9]{64}$/.test(key) ||

    !c ||

    c.key !== key ||

    c.executionAuthorised !== false ||

    c.deploymentAuthorised !== false ||

    !/^[a-f0-9]{64}$/.test(c.review)
  ) {
    throw Error("Invalid candidate");
  }

  const [
    queue,

    plan,

    draft,

    source,

    guard,

    flags,

    platform
  ] = await tx.getAll(
    db.doc(
      "revisionPlanningQueue/" + key
    ),

    db.doc(
      "paidRevisionPlans/" + key
    ),

    db.doc(
      "paidRevisionDrafts/" + key
    ),

    db.doc(
      "coreWebsiteProductionSources/" +
      c.review
    ),

    db.doc(
      "settings/buildGuard"
    ),

    db.doc(
      "settings/coreEngines"
    ),

    db.doc(
      "settings/platform"
    )
  );

  const p =
    orderedPlan(
      plan.data()
    );

  const d =
    orderedDraft(
      draft.data()
    );

  const s =
    source.data();

  const {
    owner,

    project,

    review,

    job,

    requestId
  } = p;

  if (
    !platform.exists ||

    platform.get("maintenance") ||

    flags.get("core") !== true ||

    flags.get("website") !== true ||

    queue.get("state") !==
      "assembled" ||

    queue.get("candidateDigest") !==
      c.digest ||

    queue.get("executionAuthorised") !==
      false ||

    queue.get("planDigest") !==
      c.planDigest ||

    queue.get("draftDigest") !==
      c.draftDigest ||

    p.key !== key ||

    d.key !== key ||

    digest(p) !== c.planDigest ||

    digest(d) !== c.draftDigest ||

    d.planDigest !== c.planDigest ||

    p.state !== "scoped" ||

    d.state !== "pending_checks" ||

    [p, d].some(
      x =>
        x.executionAuthorised !== false ||

        x.deploymentAuthorised !== false
    ) ||

    c.owner !== owner ||

    c.project !== project ||

    c.review !== review ||

    requestId !== digest([
      owner,

      project,

      review
    ]) ||

    !s ||

    s.owner !== owner ||

    s.project !== project ||

    s.job !== job ||

    s.reviewId !== review ||

    s.mode !== "live" ||

    s.base !== c.base ||

    s.digest !== c.productionDigest ||

    s.digest !== p.productionDigest ||

    s.sourceDigest !== p.source ||

    s.receipt !== p.receipt
  ) {
    throw Error("Release mismatch");
  }

  if (
    d.method === "external"
  ) {
    if (
      flags.get("externalAI") !== true ||

      flags.get("independentOnly") === true ||

      flags.get("paidRevisionAI") !== true
    ) {
      throw Error("Provider disabled");
    }

    checkAnswer(
      d,

      (
        await tx.get(
          db.doc(
            "paidDraftAttempts/" + key
          )
        )
      ).data()
    );
  }

  const {
    root
  } = await api.productionAccess(
    db,

    tx,

    owner,

    owner,

    project,

    "settings",

    ""
  );

  const live =
    await api.verifiedRelease(
      db,

      tx,

      await tx.get(root),

      owner,

      project
    );

  if (
    !live ||

    live.get("reviewId") !== review ||

    live.get("job") !== job ||

    live.get("sourceDigest") !==
      p.source ||

    live.get("receipt") !==
      p.receipt
  ) {
    throw Error("Stale release");
  }

  const reference =
    "stockai-revision-" + key;

  const [
    request,

    payment,

    invoice,

    agreement
  ] = await tx.getAll(
    db.doc(
      "liveRevisionRequests/" +
      requestId
    ),

    db.doc(
      "payments/" + reference
    ),

    db.doc(
      "revisionInvoices/" + key
    ),

    db.doc(
      "coreAgreements/" + job
    )
  );

  const r =
    request.data();

  const b =
    payment.data();

  const rules =
    guard.get("rules") ?? [];

  if (
    !r ||

    !b
  ) {
    throw Error(
      "Missing payment records"
    );
  }

  const q =
    liveQuote(
      agreement.get("terms.pages"),

      r.quote.pages,

      r.quote.note
    );

  const scope =
    paidScope(
      q.pages,

      q.note,

      s.entries
    );

  if (
    r.key !== key ||

    r.owner !== owner ||

    r.project !== project ||

    r.review !== review ||

    r.job !== job ||

    r.state !== "paid" ||

    r.paymentStatus !== "verified" ||

    r.executionAuthorised !== false ||

    r.reference !== reference ||

    r.invoiceNumber !==
      p.invoiceNumber ||

    b.reference !== reference ||

    b.customerId !== owner ||

    b.project !== project ||

    b.agreementId !== job ||

    b.productType !==
      "website-revision" ||

    b.status !== "success" ||

    b.mode !== "live" ||

    b.provider !== "paystack" ||

    b.currency !== "ZAR" ||

    b.amountCents !==
      q.totalCents ||

    invoice.get("total") !==
      q.totalCents ||

    invoice.get("owner") !==
      owner ||

    invoice.get("project") !==
      project ||

    invoice.get("currency") !==
      "ZAR" ||

    invoice.get("reference") !==
      reference ||

    invoice.get("number") !==
      p.invoiceNumber ||

    digest([
      owner,

      project,

      review,

      job,

      p.source,

      r.version,

      q
    ]) !== key ||

    scope.state !== "scoped" ||

    digest(scope.targets) !==
      digest(p.targets) ||

    digest(q.note) !==
      p.noteDigest ||

    digest(rules) !==
      p.policyDigest ||

    api.inspect(
      q.note,

      rules
    ).action !== "allow" ||

    api.inspect(
      d.edit.text,

      rules
    ).action !== "allow"
  ) {
    throw Error("Approval changed");
  }

  return compareFiles(
    await files(
      tx,

      source
    ),

    await files(
      tx,

      row
    ),

    p.targets,

    d,

    q.note
  );
}
