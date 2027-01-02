type Row = Record<string, any>;

function target(t: Row) {
  return {
    page: t.page,

    path: t.path,

    digest: t.digest
  };
}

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

  const {
    kind,

    text
  } = r.edit;

  if (
    ![
      "local",
      "external"
    ].includes(method) ||

    typeof kind !== "string" ||

    !/^(?:(?:replace|remove)-)?(?:heading|paragraph)$/.test(
      kind
    ) ||

    (
      method === "external" &&
      kind.includes("-")
    ) ||

    typeof text !== "string" ||

    !text.trim() ||

    text.length > 500 ||

    !Array.isArray(r.changes) ||

    !r.changes.length ||

    r.changes.length > 100
  ) {
    throw Error("Invalid draft");
  }

  return {
    key,

    planDigest,

    method,

    edit: {
      kind,

      text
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

export function checkAnswer(
  d: ReturnType<typeof orderedDraft>,

  answer?: Row
) {
  if (
    d.method === "external" &&

    (
      !answer ||

      answer.state !== "answered" ||

      answer.planDigest !==
        d.planDigest ||

      answer.classification !==
        d.edit.kind
    )
  ) {
    throw Error(
      "Provider answer mismatch"
    );
  }
}
