import {
  customerPreviewAccess,
  hash
} from "./previewAccess.mjs";

/* ==========================================
   STOCKAI CORE
   WEBSITE REVISION ACCESS MANAGEMENT
   ========================================== */

// This authorisation is restricted to
// demonstration reviews and revisions.
//
// Production publishing must continue
// using the existing purchased access checks.

export async function websiteRevisionAccess(
  db,
  tx,
  job,
  owner
) {
  /* ========================================
     VERIFY CUSTOMER PREVIEW AUTHORITY
     ======================================== */

  const p = await customerPreviewAccess(
    db,
    tx,
    job,
    owner
  );

  if (!p) {
    return null;
  }

  /* ========================================
     IDENTIFY REVISION ALLOWANCE ACCOUNT
     ======================================== */

  const purchase = await tx.get(
    db.doc(
      "appBuilderPurchases/" + p.project
    )
  );

  const unpaid = !purchase.exists;

  const account = unpaid
    ? await tx.get(
        db.doc(
          "coreWebsitePreviewPermits/" + job
        )
      )
    : purchase;

  /* ========================================
     VALIDATE UNPAID PREVIEW PERMISSION
     ======================================== */

  if (
    unpaid &&
    (
      !account.exists ||

      p.mode !== "live" ||

      account.get("id") !== job ||

      account.get("owner") !== owner ||

      account.get("project") !== p.project ||

      account.get("state") !== "queued" ||

      account.get("expires") <= Date.now()
    )
  ) {
    return null;
  }

  /* ========================================
     RETRIEVE INCLUDED REVISION ALLOWANCE
     ======================================== */

  const used =
    account.get("revisionsUsed") ?? 0;

  const limit =
    account.get("revisionLimit") ?? 4;

  if (
    !Number.isSafeInteger(used) ||

    used < 0 ||

    !Number.isSafeInteger(limit) ||

    limit < 0 ||

    limit > 4 ||

    used > limit
  ) {
    return null;
  }

  /* ========================================
     VERIFY UNPAID REVISION HISTORY
     ======================================== */

  if (unpaid) {
    const revision = p.row.get(
      "revisionId"
    );

    /* The original website preview must
       have no delivered revision rounds. */

    if (revision === undefined) {
      if (used !== 0) {
        return null;
      }
    } else {
      /* A revised website must have a
         matching permanent delivery record. */

      if (
        typeof revision !== "string" ||

        !/^[a-f0-9]{64}$/.test(revision) ||

        used === 0
      ) {
        return null;
      }

      const delivery = await tx.get(
        db.doc(
          "coreWebsiteDeliveries/" + revision
        )
      );

      if (
        delivery.get("round") !== used ||

        delivery.get("receipt") !== p.receipt ||

        delivery.get("owner") !== owner ||

        delivery.get("job") !== job ||

        delivery.get("project") !== p.project ||

        delivery.get("mode") !== p.mode
      ) {
        return null;
      }
    }
  }

  /* ========================================
     CREATE UNIQUE WEBSITE REVIEW IDENTITY
     ======================================== */

  const reviewId = hash(
    JSON.stringify([
      p.mode,
      owner,
      p.project,
      job,
      p.receipt
    ])
  );

  /* ========================================
     RETURN VERIFIED REVISION AUTHORITY
     ======================================== */

  return {
    ...p,

    account,

    unpaid,

    used,

    limit,

    reviewId
  };
}
