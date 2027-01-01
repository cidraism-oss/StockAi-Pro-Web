import "server-only";

import {getApp} from "firebase-admin/app";
import {getAuth} from "firebase-admin/auth";

import {database} from "./store";
import {fingerprint} from "./uploadShield";

export const sessionCookie =
  "__Host-stockai-portal";

export function cookieToken(
  req: Request,
  name: string
) {
  const parts = (
    req.headers.get("cookie") ?? ""
  )
    .split(";")
    .map(s => s.trim())
    .filter(
      s => s.startsWith(name + "=")
    );

  const value = parts.length === 1
    ? parts[0].slice(name.length + 1)
    : "";

  return /^[a-f0-9]{64}$/.test(value)
    ? value
    : "";
}

/*
  Only the verification endpoint may use
  this before the portal session check.
*/

export async function firebasePrincipal(
  req: Request
) {
  const token = req.headers
    .get("authorization")
    ?.match(/^Bearer (\S+)$/)?.[1];

  if (!token) return null;

  const db = database();

  const user = await getAuth(
    getApp("stockai-web")
  )
    .verifyIdToken(token, true)
    .catch(() => null);

  if (
    !user?.email_verified ||
    !user.email ||
    !Number.isSafeInteger(user.auth_time)
  ) {
    return null;
  }

  const {uid, email} = user;

  const role =
    user.role === "admin" ||
    user.role === "sales" ||
    user.role === "partner"
      ? user.role
      : "customer";

  if (
    role === "customer" &&
    uid !== process.env.STOCKAI_OWNER_UID
  ) {
    const hold = await db
      .collection("shieldRestrictions")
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

  const factor =
    user.firebase?.sign_in_second_factor ??
    "";

  const binding = fingerprint(
    JSON.stringify([
      "portal-v1",
      uid,
      email,
      role,
      user.auth_time,
      factor
    ])
  );

  return {
    db,
    uid,
    email,
    role,
    binding,

    authTime:
      user.auth_time,

    factor
  };
}

export async function validPortalSession(
  req: Request,

  p: NonNullable<
    Awaited<
      ReturnType<typeof firebasePrincipal>
    >
  >
) {
  const token = cookieToken(
    req,
    sessionCookie
  );

  if (!token) return false;

  const row = await p.db
    .collection("corePortalSessions")
    .doc(fingerprint(token))
    .get();

  const d = row.data();

  return (
    !!d &&

    d.binding === p.binding &&

    Number.isSafeInteger(d.expires) &&

    d.expires > Date.now()
  );
}

export async function identity(
  req: Request
) {
  const p = await firebasePrincipal(req);

  if (
    !p ||
    !await validPortalSession(req, p)
  ) {
    return null;
  }

  const {
    db,
    uid,
    email,
    role
  } = p;

  return {
    db,
    uid,
    email,
    role
  };
}
