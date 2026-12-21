import {
  access,
  hash
} from "../src/lib/previewAccess.mjs";

import {
  policy
} from "../src/lib/assistantPermissions.mjs";

import {
  previews
} from "./demoLifecycle.mjs";

function validSessionId(value) {
  return (
    typeof value === "string" &&

    /^[a-f0-9]{40}$/.test(value)
  );
}

function validSecret(value) {
  return (
    typeof value === "string" &&

    /^[a-f0-9]{64}$/.test(value)
  );
}

export async function feedbackContext(
  db,
  tx,
  mode,
  id,
  secret
) {
  if (
    !["test", "live"].includes(mode) ||

    !validSessionId(id) ||

    !validSecret(secret)
  ) {
    return null;
  }

  const ref = db.doc(
    "corePreviewSessions/" + id
  );

  const snapshot =
    await tx.get(ref);

  if (!snapshot.exists) {
    return null;
  }

  const session =
    snapshot.data();

  const now =
    Date.now();

  if (
    !session ||

    session.mode !== mode ||

    !Number.isFinite(
      session.expires
    ) ||

    session.expires <= now ||

    session.cookieHash !==
      hash(secret)
  ) {
    return null;
  }

  const project =
    await access(
      db,

      tx,

      session.job,

      session.owner
    );

  if (
    !project?.ready ||

    project.mode !== mode ||

    project.receipt !==
      session.receipt ||

    project.lease !==
      session.lease ||

    project.expires !==
      session.expires
  ) {
    return null;
  }

  const local =
    previews.get(
      session.receipt
    );

  if (
    !local ||

    local.lease !==
      session.lease ||

    local.owner !==
      session.owner ||

    local.project !==
      project.project ||

    local.mode !== mode ||

    !local.host ||

    local.host.closed ||

    local.expires <= now
  ) {
    return null;
  }

  const permissions =
    await policy(
      db,

      tx,

      session.job,

      session.owner,

      project.project,

      mode
    );

  if (
    !permissions?.flags.assistant
  ) {
    return null;
  }

  return {
    ref,

    session:
      session.cookieHash,

    receipt:
      session.receipt,

    lease:
      session.lease,

    expires:
      session.expires,

    scope: {
      owner:
        session.owner,

      project:
        project.project,

      job:
        session.job,

      mode
    }
  };
}

function sameScope(a, b) {
  return (
    !!a &&

    !!b &&

    a.owner === b.owner &&

    a.project === b.project &&

    a.job === b.job &&

    a.mode === b.mode
  );
}

export function feedbackAuthoriser(
  db,
  mode,
  id,
  secret,
  expected
) {
  return async tx => {
    if (
      !expected ||

      !expected.scope ||

      expected.expires <=
        Date.now()
    ) {
      return false;
    }

    const current =
      await feedbackContext(
        db,

        tx,

        mode,

        id,

        secret
      );

    if (!current) {
      return false;
    }

    if (
      current.session !==
        expected.session ||

      current.receipt !==
        expected.receipt ||

      current.lease !==
        expected.lease ||

      current.expires !==
        expected.expires ||

      !sameScope(
        current.scope,

        expected.scope
      )
    ) {
      return false;
    }

    return true;
  };
}

export async function resolveFeedbackContext(
  db,
  mode,
  id,
  secret
) {
  return db.runTransaction(
    async tx =>
      feedbackContext(
        db,

        tx,

        mode,

        id,

        secret
      )
  );
}
