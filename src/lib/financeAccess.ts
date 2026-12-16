import "server-only";

import {
  createHash
} from "node:crypto";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  safeId
} from "./projectFinance";

export class Denied extends Error {}

export async function financeAccess(
  db: Firestore,

  tx: Transaction,

  uid: string,

  mode: string
) {
  if (
    !safeId(uid) ||
    ![
      "test",
      "live"
    ].includes(mode)
  ) {
    throw new Denied();
  }

  const [
    customer,
    user,
    settings
  ] = await tx.getAll(
    db
      .collection("customers")
      .doc(uid),

    db
      .collection("users")
      .doc(uid),

    db.doc("settings/app_pricing")
  );

  const product = settings.get(
    "financeai"
  );

  if (
    !customer.exists ||
    user.get("role") !== "customer" ||
    !product ||
    typeof product !== "object" ||
    product.currency !== "ZAR" ||
    (
      mode === "live" &&
      (
        product.active !== true ||
        product.comingSoon !== false
      )
    )
  ) {
    throw new Denied();
  }

  const subs = await tx.get(
    db
      .collection("subscriptions")
      .where(
        "customerId",
        "==",
        uid
      )
  );

  const ok = subs.docs.some(d => {
    const s = d.data();

    return (
      s.customerId === uid &&
      s.appId === "financeai" &&
      s.status === "active" &&
      s.mode === mode &&
      s.verified === true &&
      Number.isSafeInteger(
        s.accessUntilMs
      ) &&
      s.accessUntilMs > Date.now()
    );
  });

  if (!ok) {
    throw new Denied();
  }

  const key = createHash("sha256")
    .update(
      JSON.stringify([
        "financeai",
        uid,
        mode
      ])
    )
    .digest("hex");

  const book = db
    .collection("financeAiWorkspaces")
    .doc(key);

  const saved = await tx.get(book);

  if (
    saved.exists &&
    (
      saved.get("owner") !== uid ||
      saved.get("mode") !== mode ||
      saved.get("product") !== "financeai"
    )
  ) {
    throw new Denied();
  }

  return {
    book,
    saved
  };
}
