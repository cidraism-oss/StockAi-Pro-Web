import "server-only";

import {
  createHmac,
  timingSafeEqual
} from "node:crypto";

import {
  getApp
} from "firebase-admin/app";

import {
  getAuth
} from "firebase-admin/auth";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  postCommission
} from "./commissions";

export const cookieName =
  "__Host-stockai-ref";

export const lifetime =
  30 * 86400;

export const validCode = (
  code: string
) =>
  /^[0-9a-f]{32}$/.test(code);

function sign(value: string) {
  const secret =
    process.env.REFERRAL_COOKIE_SECRET;

  if (
    !secret ||
    secret.length < 32
  ) {
    throw Error(
      "Referral signing unavailable"
    );
  }

  return createHmac(
    "sha256",
    secret
  )
    .update(value)
    .digest("hex");
}

export function issue(
  code: string
) {
  const value =
    code +
    "." +
    (
      Date.now() +
      lifetime * 1000
    );

  return (
    value +
    "." +
    sign(value)
  );
}

export function read(
  value = ""
) {
  const [
    code,
    end,
    signature,
    extra
  ] = value.split(".");

  if (
    extra !== undefined ||
    !validCode(code) ||
    !/^\d{13}$/.test(end) ||
    Number(end) <= Date.now() ||
    !/^[a-f0-9]{64}$/.test(
      signature
    )
  ) {
    return "";
  }

  return timingSafeEqual(
    Buffer.from(signature),

    Buffer.from(
      sign(code + "." + end)
    )
  )
    ? code
    : "";
}

export async function representative(
  db: Firestore,

  code: string
) {
  if (!validCode(code)) {
    return null;
  }

  const doc = await db
    .collection("referralCodes")
    .doc(code)
    .get();

  const uid = doc.get("repId");

  if (
    !uid ||
    doc.get("active") !== true
  ) {
    return null;
  }

  const rep = await getAuth(
    getApp("stockai-web")
  )
    .getUser(uid)
    .catch(e => {
      if (
        e.code === "auth/user-not-found"
      ) {
        return null;
      }

      throw e;
    });

  return rep?.emailVerified &&
    !rep.disabled &&
    rep.customClaims?.role === "sales"
    ? uid
    : null;
}

// Called by billing only after it creates
// an immutable verified charge.

export async function creditReferral(
  db: Firestore,

  id: string
) {
  if (
    !/^[a-zA-Z0-9_-]{1,128}$/.test(id)
  ) {
    throw Error(
      "Invalid event"
    );
  }

  const charge = (
    await db
      .collection(
        "verifiedCommissionEvents"
      )
      .doc(id)
      .get()
  ).data();

  if (
    !charge ||
    charge.kind !== "charge" ||
    !charge.customerId
  ) {
    throw Error(
      "Missing charge"
    );
  }

  const link = db
    .collection(
      "customerReferrals"
    )
    .doc(charge.customerId);

  const saved = await link.get();

  if (
    !saved.exists ||
    saved.get("repId") !==
      charge.repId ||
    charge.customerId ===
      charge.repId
  ) {
    throw Error(
      "Referral mismatch"
    );
  }

  const posted =
    await postCommission(
      db,
      id
    );

  await db.runTransaction(
    async tx => {
      const current =
        await tx.get(link);

      if (
        current.get("converted") ===
        false
      ) {
        tx.update(link, {
          converted: true,

          convertedAt: Date.now(),

          eventId: id
        });
      }
    }
  );

  return posted;
}
