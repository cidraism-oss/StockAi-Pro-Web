/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   REVISION RECORD RECONSTRUCTION
   ========================================== */

type Row = Record<string, any>;

/* ==========================================
   NORMALISE INDIVIDUAL FILE TARGETS
   ========================================== */

function target(
  t: Row
) {
  return {
    page:
      t.page,

    path:
      t.path,

    digest:
      t.digest
  };
}

/* ==========================================
   RECONSTRUCT APPROVED DEVELOPMENT PLAN
   ========================================== */

export function orderedPlan(
  r: Row
) {
  const {
    owner,

    project,

    job,

    review,

    source,

    productionDigest,

    receipt,

    key,

    requestId,

    invoiceNumber,

    policyDigest,

    noteDigest,

    state,

    reason,

    executionAuthorised,

    deploymentAuthorised
  } = r;

  return {
    owner,

    project,

    job,

    review,

    source,

    productionDigest,

    receipt,

    key,

    requestId,

    invoiceNumber,

    policyDigest,

    noteDigest,

    state,

    reason,

    targets:
      r.targets.map(target),

    executionAuthorised,

    deploymentAuthorised
  };
}

/* ==========================================
   RECONSTRUCT GENERATED REVISION DRAFT
   ========================================== */

export function orderedDraft(
  r: Row
) {
  const {
    key,

    planDigest,

    method,

    state,

    executionAuthorised,

    deploymentAuthorised
  } = r;

  return {
    key,

    planDigest,

    method,

    edit: {
      kind:
        r.edit.kind,

      text:
        r.edit.text
    },

    changes:
      r.changes.map(
        (t: Row) => ({
          ...target(t),

          resultDigest:
            t.resultDigest
        })
      ),

    state,

    executionAuthorised,

    deploymentAuthorised
  };
}
