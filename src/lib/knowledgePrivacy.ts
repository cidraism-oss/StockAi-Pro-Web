import "server-only";

import {
  createHash
} from "node:crypto";

/* ==========================================
   STOCKAI-CORE KNOWLEDGE PRIVACY
   ========================================== */

export type Scope = {
  owner: string;
  project: string;
  mode: "live" | "test";
};

/* ==========================================
   GENERATE STABLE KNOWLEDGE REFERENCE
   ========================================== */

export const digest = (
  x: unknown
) =>
  createHash("sha256")
    .update(JSON.stringify(x))
    .digest("hex");

/* ==========================================
   VERIFY KNOWLEDGE FINGERPRINT FORMAT
   ========================================== */

export const fingerprint = (
  x: unknown
): x is string =>
  typeof x === "string" &&
  /^[a-f0-9]{64}$/.test(x);

/* ==========================================
   CREATE ISOLATED PROJECT KNOWLEDGE SCOPE
   ========================================== */

export function scopeKey(
  s: Scope
) {
  if (
    !s ||

    ![
      s.owner,
      s.project
    ].every(
      v =>
        typeof v === "string" &&
        !!v.trim() &&
        v.length <= 256 &&
        !v.includes("/")
    ) ||

    ![
      "test",
      "live"
    ].includes(s.mode)
  ) {
    throw Error(
      "Invalid knowledge scope"
    );
  }

  return digest([
    s.owner,
    s.project,
    s.mode
  ]);
}

/* ==========================================
   VERIFY DEVELOPMENT KNOWLEDGE OWNERSHIP
   ========================================== */

export function sameScope(
  s: Scope,

  record?: Record<string, unknown>
) {
  return (
    record?.owner === s.owner &&

    record.project === s.project &&

    record.mode === s.mode
  );
}
