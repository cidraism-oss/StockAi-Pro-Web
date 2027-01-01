import "server-only";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  capabilities,
  type Command
} from "./aiCapabilities";

import {
  policy
} from "./assistantPermissions.mjs";

import {
  AccessDenied,
  productionAccess,
  verifiedRelease,
  featureSettings
} from "./productionAccess";

export async function capabilityAccess(
  db: Firestore,
  tx: Transaction,
  uid: string,
  cmd: Command
) {
  const {
    owner,
    project,
    id
  } = cmd;

  const cap = capabilities[id];

  if (
    cap.ownerOnly &&
    uid !== owner
  ) {
    throw new AccessDenied();
  }

  const {
    root,
    approved
  } = await productionAccess(
    db,
    tx,
    uid,
    owner,
    project,
    cap.action,

    uid === owner
      ? "ai"
      : cap.module
  );

  if (!approved.includes(cap.module)) {
    throw new AccessDenied();
  }

  const ref = root
    .collection("_system")
    .doc("features-v1");

  const [
    env,
    row
  ] = await tx.getAll(
    root,
    ref
  );

  const plan = await verifiedRelease(
    db,
    tx,
    env,
    owner,
    project
  );

  if (!plan) {
    throw new AccessDenied();
  }

  const permissions = await policy(
    db,
    tx,
    plan.get("job"),
    owner,
    project,
    "live"
  );

  const flags = permissions?.flags;

  if (
    !flags?.assistant ||
    !flags.workspace ||
    (
      cap.action === "draft" &&
      !flags.drafts
    )
  ) {
    throw new AccessDenied();
  }

  const schemaId = env.get("schemaId");

  const state = featureSettings(
    row,
    schemaId,
    approved
  );

  if (
    !state.selected.includes(cap.feature)
  ) {
    throw new AccessDenied();
  }

  return {
    root,
    ref,
    state,
    schemaId,

    release:
      env.get("activeReviewId"),

    revision:
      permissions!.revision
  };
}
