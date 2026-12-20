import "server-only";

import {
  getApp
} from "firebase-admin/app";

import {
  getAuth
} from "firebase-admin/auth";

import {
  database
} from "./store";

export async function identity(
  req: Request
) {
  const token = req.headers
    .get("authorization")
    ?.match(
      /^Bearer (\S+)$/
    )?.[1];

  if (!token) {
    return null;
  }

  const db = database();

  const user = await getAuth(
    getApp("stockai-web")
  )
    .verifyIdToken(
      token,

      true
    )
    .catch(() => null);

  if (
    !user?.email_verified ||
    !user.email
  ) {
    return null;
  }

  const {
    uid,

    email
  } = user;

  const role =
    user.role === "admin" ||

    user.role === "sales" ||

    user.role === "partner"

      ? user.role

      : "customer";

  // Check active StockAI-Shield customer
  // restrictions before granting access.

  if (
    role === "customer" &&

    uid !== process.env.STOCKAI_OWNER_UID
  ) {
    const hold = await db
      .collection(
        "shieldRestrictions"
      )
      .doc(uid)
      .get();

    if (
      hold.exists &&

      (
        hold.get("actor") !== uid ||

        !Number.isSafeInteger(
          hold.get("until")
        ) ||

        hold.get("until") > Date.now()
      )
    ) {
      return null;
    }
  }

  return {
    db,

    uid,

    email,

    role
  };
}
