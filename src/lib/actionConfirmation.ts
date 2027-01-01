import {
  randomBytes
} from "node:crypto";

import type {
  Capability
} from "./aiCapabilities";

export type Binding = {
  actor: string;
  owner: string;
  project: string;
  id: Capability;
  release: string;
  schemaId: string;
  version: number;
  revision: number;
};

export function issueConfirmation(
  binding: Binding,
  now: number
) {
  return {
    ...binding,

    token: randomBytes(32)
      .toString("hex"),

    issued: now,

    expires: now + 120000
  };
}

export function matchesConfirmation(
  saved: Record<string, unknown> | undefined,
  binding: Binding,
  token: string,
  now: number
) {
  return (
    !!saved &&

    /^[a-f0-9]{64}$/.test(token) &&

    saved.token === token &&

    typeof saved.issued === "number" &&

    Number.isSafeInteger(saved.issued) &&

    saved.expires ===
      saved.issued + 120000 &&

    saved.issued <= now &&

    now < saved.issued + 120000 &&

    Object.entries(binding).every(
      ([key, value]) =>
        saved[key] === value
    )
  );
}
