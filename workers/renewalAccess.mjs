/* ==========================================
   STOCKAI-PRO WEBSITE BILLING ACCESS
   ========================================== */

export function canServe(
  settings,

  plan,

  binding
) {
  /* ========================================
     GLOBAL SUBSCRIPTION SWITCHES
     ======================================== */

  if (
    settings?.websiteRenewals !== true ||

    settings.websiteRenewalEnforcement !== true
  ) {
    return true;
  }

  /*
     First publication happens before
     automatic renewal discovery.
  */

  if (!plan) {
    return true;
  }

  const t = binding.target;

  /* ========================================
     VERIFY ORIGINAL WEBSITE IDENTITY
     ======================================== */

  if (
    plan.reviewId !== t.reviewId ||

    plan.owner !== t.owner ||

    plan.job !== t.job ||

    plan.project !== t.project ||

    plan.digest !== binding.paymentDigest
  ) {
    return false;
  }

  /* ========================================
     VERIFY SUBSCRIPTION ACCESS
     ======================================== */

  return plan.suspended === false;
}

/* ==========================================
   LIVE BILLING ACCESS CHECK
   ========================================== */

export async function billingAllows(
  db,

  binding
) {
  const [
    cfg,
    row
  ] = await db.getAll(
    db.doc(
      "settings/coreEngines"
    ),

    db.doc(
      "coreWebsiteRenewals/" +
      binding.target.reviewId
    )
  );

  return canServe(
    cfg.data(),

    row.data(),

    binding
  );
}
