import "server-only";

import {
  createHmac,
  randomInt,
  randomUUID,
  timingSafeEqual
} from "node:crypto";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  Blocked
} from "./uploadShield";

import {
  reserveMail
} from "./verificationDelivery";

function signature(
  id: string,
  binding: string,
  code: string
) {
  const secret =
    process.env.VERIFICATION_SECRET;

  if (
    !secret ||
    secret.length < 32
  ) {
    throw new Blocked(
      "Verification unavailable.",
      503
    );
  }

  return createHmac(
    "sha256",
    secret
  )
    .update(
      JSON.stringify([
        "shop-v1",
        id,
        binding,
        code
      ])
    )
    .digest();
}

export async function issuePurchase(
  db: Firestore,
  tx: Transaction,
  id: string,
  binding: string,
  email: string,
  ip: string
) {
  const now = Date.now();

  const code = String(
    randomInt(1000000)
  ).padStart(6, "0");

  const key = randomUUID();

  const digest = signature(
    id,
    binding,
    code
  ).toString("hex");

  const ref = db
    .collection("corePurchaseCodes")
    .doc(id);

  const old = await tx.get(ref);

  if (
    old.exists &&
    old.get("binding") !== binding
  ) {
    throw new Blocked(
      "Start a new checkout.",
      409
    );
  }

  await reserveMail(
    db,
    tx,
    email,
    ip,
    now
  );

  tx.set(ref, {
    binding,

    digest,

    attempts: 0,

    expires:
      now + 600000,

    deleteAt:
      new Date(
        now + 86400000
      )
  });

  return {
    code,
    key
  };
}

export async function checkPurchase(
  db: Firestore,
  tx: Transaction,
  id: string,
  binding: string,
  code: unknown
) {
  const ref = db
    .collection("corePurchaseCodes")
    .doc(id);

  const row = await tx.get(ref);

  const d = row.data();

  if (
    !d ||

    d.binding !== binding ||

    !Number.isSafeInteger(d.expires) ||

    Date.now() >= d.expires ||

    !Number.isSafeInteger(d.attempts) ||

    d.attempts < 0 ||

    d.attempts >= 5 ||

    typeof code !== "string" ||

    !/^\d{6}$/.test(code) ||

    !/^[a-f0-9]{64}$/.test(d.digest)
  ) {
    return null;
  }

  if (
    !timingSafeEqual(
      signature(
        id,
        binding,
        code
      ),

      Buffer.from(
        d.digest,
        "hex"
      )
    )
  ) {
    tx.update(ref, {
      attempts:
        d.attempts + 1
    });

    return null;
  }

  return ref;
}
