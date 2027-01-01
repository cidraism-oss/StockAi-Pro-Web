import "server-only";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  digest,
  fingerprint
} from "./knowledgePrivacy";

export type Provider =
  | "firebase"
  | "s3";

export type Target = {
  provider: Provider;

  location: string;
};

export const maxBytes =
  16777216;

export function objectPath(
  id: string
) {
  if (!fingerprint(id)) {
    throw Error(
      "Invalid archive ID"
    );
  }

  return (
    "website-archives/v1/" +
    id.slice(0, 2) +
    "/" +
    id +
    ".bin"
  );
}

export function targetId(
  t: Target
) {
  if (
    ![
      "firebase",
      "s3"
    ].includes(t.provider) ||

    !fingerprint(t.location)
  ) {
    throw Error(
      "Invalid archive target"
    );
  }

  return digest([
    t.provider,
    t.location
  ]);
}

function totals(
  raw?: Record<string, unknown>
) {
  const bytes = raw
    ? raw.bytes
    : 0;

  const count = raw
    ? raw.count
    : 0;

  if (
    typeof bytes !== "number" ||

    !Number.isSafeInteger(bytes) ||

    bytes < 0 ||

    typeof count !== "number" ||

    !Number.isSafeInteger(count) ||

    count < 0
  ) {
    throw Error(
      "Invalid storage counters"
    );
  }

  return {
    bytes,
    count
  };
}

export async function recordCopy(
  db: Firestore,

  t: Target,

  id: string,

  scope: string,

  bytes: number
) {
  objectPath(id);

  if (
    !fingerprint(scope) ||

    !Number.isSafeInteger(bytes) ||

    bytes < 1 ||

    bytes > maxBytes
  ) {
    throw Error(
      "Invalid archive size"
    );
  }

  const root = db.doc(
    "websiteStorageUsage/" +
      targetId(t)
  );

  const item = root
    .collection("objects")
    .doc(id);

  const project = root
    .collection("scopes")
    .doc(scope);

  return db.runTransaction(
    async tx => {
      const [
        prior,
        all,
        local
      ] = await tx.getAll(
        item,
        root,
        project
      );

      if (prior.exists) {
        if (
          prior.get("bytes") !== bytes ||

          prior.get("scope") !== scope
        ) {
          throw Error(
            "Archive conflict"
          );
        }

        return false;
      }

      const at = Date.now();

      for (
        const row of [
          all,
          local
        ]
      ) {
        const old =
          totals(row.data());

        tx.set(
          row.ref,

          {
            ...totals({
              bytes:
                old.bytes + bytes,

              count:
                old.count + 1
            }),

            provider:
              t.provider,

            at
          }
        );
      }

      tx.create(
        item,

        {
          scope,
          bytes,
          at
        }
      );

      return true;
    }
  );
}

export async function storageUsage(
  db: Firestore,

  t: Target,

  scope?: string
) {
  const root = db.doc(
    "websiteStorageUsage/" +
      targetId(t)
  );

  if (
    scope !== undefined &&
    !fingerprint(scope)
  ) {
    throw Error(
      "Invalid project scope"
    );
  }

  const row = await (
    scope
      ? root
          .collection("scopes")
          .doc(scope)

      : root
  ).get();

  const {
    bytes,
    count
  } = totals(row.data());

  const raw = scope
    ? undefined

    : process.env[
        t.provider === "firebase"
          ? "WEBSITE_FIREBASE_CAPACITY_BYTES"
          : "WEBSITE_S3_CAPACITY_BYTES"
      ];

  const limit =
    raw &&

    /^\d+$/.test(raw) &&

    Number.isSafeInteger(
      Number(raw)
    ) &&

    Number(raw) > 0

      ? Number(raw)
      : null;

  return {
    provider: t.provider,

    bytes,

    count,

    at:
      row.get("at") ?? null,

    limit,

    remaining: limit
      ? Math.max(
          0,
          limit - bytes
        )
      : null,

    status:
      !limit
        ? "unknown"

        : bytes >= limit
          ? "full"

          : bytes >= limit * 0.8
            ? "warning"

            : "normal"
  };
}
