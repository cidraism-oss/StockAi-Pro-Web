import { createHash } from "node:crypto";

/* ==========================================
   STOCKAI CORE
   WEBSITE PREVIEW ACCESS MANAGEMENT
   ========================================== */

export const hash = (value) =>
  createHash("sha256")
    .update(value)
    .digest("hex");

/* ==========================================
   VALIDATE PREVIEW DOMAIN
   ========================================== */

export function previewDomain() {
  const domain =
    process.env.STOCKAI_PREVIEW_DOMAIN ?? "";

  if (
    domain.length > 200 ||
    !/^(?:[a-z0-9-]+\.)+[a-z]{2,63}$/.test(domain) ||
    /(^|\.)stockai-pro\.co\.za$/.test(domain)
  ) {
    throw Error(
      "Separate preview domain required"
    );
  }

  return domain;
}

/* ==========================================
   STANDARD PURCHASED WEBSITE ACCESS
   ========================================== */

export function access(
  db,
  tx,
  job,
  owner
) {
  return verify(
    db,
    tx,
    job,
    owner,
    false
  );
}

/* ==========================================
   AUTHORISED CUSTOMER PREVIEW ACCESS
   ========================================== */

export function customerPreviewAccess(
  db,
  tx,
  job,
  owner
) {
  return verify(
    db,
    tx,
    job,
    owner,
    true
  );
}

/* ==========================================
   VERIFY WEBSITE ACCESS
   ========================================== */

async function verify(
  db,
  tx,
  job,
  owner,
  allowPreview
) {
  if (
    typeof job !== "string" ||
    typeof owner !== "string" ||
    !/^[A-Za-z0-9-]{1,100}$/.test(job) ||
    !/^[\w-]{1,128}$/.test(owner)
  ) {
    return null;
  }

  /* Retrieve original website build */

  const build = await tx.get(
    db.doc("coreBuildJobs/" + job)
  );

  const s = build.get("scope");

  /* Identify the active website version */

  const original = build.get(
    "workflow.receipts.packageDemo"
  );

  const active = build.get(
    "previewReceipt"
  );

  const receipt = active ?? original;

  const validReceipt = (value) =>
    typeof value === "string" &&
    /^package-v1-[a-f0-9]{64}$/.test(value);

  /* Validate website ownership and status */

  if (
    build.get("status") !== "completed" ||
    build.get("engine") !== "website" ||
    s?.owner !== owner ||
    s.quoteId !== job ||
    s.delivery !== "demo" ||
    !["live", "test"].includes(s.mode) ||
    typeof s.project !== "string" ||
    !/^[\w-]{1,128}$/.test(s.project) ||
    !validReceipt(original) ||
    !validReceipt(receipt)
  ) {
    return null;
  }

  /* Retrieve access authorities */

  const [
    row,
    link,
    purchase,
    agreement,
    flags,
    platform,
    hold
  ] = await tx.getAll(
    db.doc(
      "coreDemoDeployments/" + receipt
    ),

    db.doc(
      "coreProductLinks/" +
        hash("website-demo-v1:" + job)
    ),

    db.doc(
      "appBuilderPurchases/" + s.project
    ),

    db.doc(
      "coreAgreements/" + job
    ),

    db.doc("settings/coreEngines"),

    db.doc("settings/platform"),

    db.doc(
      "shieldRestrictions/" + owner
    )
  );

  const test =
    purchase.get("mode") === "test" ||
    purchase.get("status") === "test_purchase";

  /* ========================================
     PLATFORM AND CUSTOMER VALIDATION
     ======================================== */

  if (
    flags.get("core") !== true ||
    flags.get("website") !== true ||
    platform.get("maintenance") === true ||
    platform.get("demosPaused") === true ||

    (
      hold.exists &&
      (
        hold.get("actor") !== owner ||
        !Number.isSafeInteger(
          hold.get("until")
        ) ||
        hold.get("until") > Date.now()
      )
    ) ||

    link.get("paused") !== false ||

    row.get("receipt") !== receipt ||

    [row, link].some(
      (d) =>
        d.get("owner") !== owner ||
        d.get("job") !== job ||
        d.get("mode") !== s.mode ||
        d.get("project") !== s.project
    )
  ) {
    return null;
  }

  /* ========================================
     PRE-PAYMENT PREVIEW AUTHORISATION
     ======================================== */

  let permitUntil = null;

  if (
    build.get("previewDigest") !== undefined ||
    build.get("previewExpires") !== undefined
  ) {
    if (
      !allowPreview ||
      purchase.exists ||
      agreement.exists ||
      s.mode !== "live" ||

      link.get("protocol") !== 1 ||

      link.get("permission") !== "directory" ||

      link.get("source") !==
        build.get("workflow.receipts.generate") ||

      link.get("assistant") !==
        build.get("workflow.receipts.assistant")
    ) {
      return null;
    }

    const {
      checkPreviewWorker
    } = await import("./previewWorkerAccess.ts");

    const {
      AccessDenied
    } = await import("./productionAccess.ts");

    try {
      const permit = await checkPreviewWorker(
        db,
        tx,
        build
      );

      permitUntil = permit.expires;
    } catch (error) {
      if (error instanceof AccessDenied) {
        return null;
      }

      throw error;
    }
  } else if (
    /* Existing purchased website validation */

    purchase.get("ownerUid") !== owner ||

    purchase.get("quoteId") !== job ||

    (
      test
        ? "test"
        : purchase.get("mode")
    ) !== s.mode ||

    agreement.get("owner") !== owner ||

    agreement.get("receipt.project") !==
      s.project ||

    agreement.get("terms.id") !== job ||

    agreement.get("terms.mode") !== s.mode ||

    agreement.get("terms.engine") !==
      "website" ||

    agreement.get("paymentStatus") !==
      (
        test
          ? "test_only"
          : "verified"
      )
  ) {
    return null;
  }

  /* ========================================
     VERIFY DELIVERED WEBSITE REVISIONS
     ======================================== */

  if (receipt !== original) {
    const id = row.get("revisionId");

    if (
      typeof id !== "string" ||
      !/^[a-f0-9]{64}$/.test(id)
    ) {
      return null;
    }

    /* Retrieve permanent delivery record */

    const delivery = await tx.get(
      db.doc(
        "coreWebsiteDeliveries/" + id
      )
    );

    const source = delivery.get(
      "sourceReceipt"
    );

    const candidate = delivery.get(
      "candidateId"
    );

    const digest = delivery.get(
      "digest"
    );

    /* Verify revision identity */

    if (
      !delivery.exists ||

      !validReceipt(source) ||

      source === receipt ||

      id !== hash(
        JSON.stringify([
          s.mode,
          owner,
          s.project,
          job,
          source
        ])
      ) ||

      typeof candidate !== "string" ||

      !/^[\w-]{1,128}$/.test(candidate) ||

      typeof digest !== "string" ||

      !/^[a-f0-9]{64}$/.test(digest) ||

      receipt !==
        "package-v1-" +
        hash(
          JSON.stringify([
            "revision-v1",
            id,
            candidate,
            digest
          ])
        ) ||

      [
        "owner",
        "job",
        "project",
        "mode",
        "receipt",
        "candidateId",
        "digest"
      ].some(
        (field) =>
          delivery.get(field) !== row.get(field)
      )
    ) {
      return null;
    }
  }

  /* ========================================
     VERIFY ACTIVE HOSTING LEASE
     ======================================== */

  const {
    lease,
    expires,
    leaseUntil,
    status
  } = row.data();

  if (
    permitUntil !== null &&
    permitUntil <= Date.now()
  ) {
    return null;
  }

  const ready =
    status === "hosting" &&
    typeof lease === "string" &&
    !!lease &&
    Number.isSafeInteger(expires) &&
    expires > Date.now() &&
    Number.isSafeInteger(leaseUntil) &&
    leaseUntil > Date.now();

  /* ========================================
     RETURN VERIFIED PREVIEW ACCESS
     ======================================== */

  return {
    row,

    receipt,

    lease,

    expires:
      permitUntil !== null &&
      Number.isSafeInteger(expires)
        ? Math.min(expires, permitUntil)
        : expires,

    status,

    ready,

    mode: s.mode,

    project: s.project
  };
}

/* ==========================================
   VERIFY ACTIVE CUSTOMER PREVIEW SESSION

   Prevent previous website versions from
   remaining accessible after a revision.

   Confirm the authenticated session matches
   the currently authorised deployment.
   ========================================== */

export function matchesPreview(
  preview,
  session,
  local,
  mode
) {
  return !!(
    preview?.ready &&
    session &&
    local?.host &&

    preview.mode === mode &&

    session.mode === mode &&

    local.mode === mode &&

    preview.receipt === session.receipt &&

    preview.lease === session.lease &&

    local.lease === session.lease &&

    preview.expires === session.expires &&

    local.owner === session.owner &&

    local.project === preview.project &&

    !local.host.closed
  );
}
