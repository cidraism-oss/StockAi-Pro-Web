import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  randomBytes
} from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  digest,
  scopeKey,
  type Scope
} from "./knowledgePrivacy";

import {
  binding
} from "./infrastructureSecrets";

import {
  firebaseTarget,
  getFirebase,
  putFirebase
} from "./firebaseStorage";

import {
  s3Target,
  getS3,
  putS3
} from "./s3Storage";

import {
  recordCopy,
  targetId,
  maxBytes,
  type Provider,
  type Target
} from "./storageUsage";

export type Archive = {
  scope: Scope;

  job: string;

  receipt: string;

  target: Target;

  keyId: string;
};

function key(
  id: string
) {
  if (
    typeof id !== "string" ||

    !/^[a-z0-9-]{1,48}$/.test(id)
  ) {
    throw Error(
      "Invalid archive key ID"
    );
  }

  const keys = JSON.parse(
    process.env.WEBSITE_ARCHIVE_KEYS ??
      "{}"
  );

  const hex = keys?.[id];

  if (
    typeof hex !== "string" ||

    !/^[a-f0-9]{64}$/i.test(hex)
  ) {
    throw Error(
      "Archive key unavailable"
    );
  }

  return Buffer.from(
    hex,
    "hex"
  );
}

export function archiveId(
  a: Archive
) {
  if (
    typeof a.job !== "string" ||

    !/^[A-Za-z0-9-]{1,100}$/.test(
      a.job
    ) ||

    typeof a.receipt !== "string" ||

    !/^package-v1-[a-f0-9]{64}$/.test(
      a.receipt
    ) ||

    typeof a.keyId !== "string" ||

    !/^[a-z0-9-]{1,48}$/.test(
      a.keyId
    )
  ) {
    throw Error(
      "Invalid archive reference"
    );
  }

  return digest([
    "archive-v1",

    scopeKey(a.scope),

    a.job,

    a.receipt,

    targetId(a.target),

    a.keyId
  ]);
}

export async function target(
  db: Firestore,

  provider: Provider
) {
  const cfg = await db.doc(
    "settings/coreEngines"
  ).get();

  if (
    provider === "firebase" &&

    cfg.get(
      "websiteFirebaseArchives"
    ) === true
  ) {
    return firebaseTarget();
  }

  if (
    provider === "s3" &&

    cfg.get(
      "websiteOffsiteStorage"
    ) === true
  ) {
    const check = await db.doc(
      "websiteInfrastructureChecks/storage"
    ).get();

    const expected =
      binding("storage");

    if (
      expected &&

      check.get("passed") === true &&

      check.get("key") === expected
    ) {
      return s3Target();
    }
  }

  throw Error(
    "Archive destination disabled or unchecked"
  );
}

export async function destination(
  db: Firestore,

  provider: Provider
) {
  const keyId =
    process.env.WEBSITE_ARCHIVE_KEY_ID ??
    "";

  key(keyId);

  return {
    keyId,

    target:
      await target(
        db,
        provider
      )
  };
}

async function permit(
  db: Firestore,

  a: Archive
) {
  if (
    targetId(
      await target(
        db,
        a.target.provider
      )
    ) !== targetId(a.target)
  ) {
    throw Error(
      "Archive destination changed"
    );
  }
}

export async function readArchive(
  db: Firestore,

  a: Archive
) {
  const id =
    archiveId(a);

  const secret =
    key(a.keyId);

  await permit(
    db,
    a
  );

  const raw = await (
    a.target.provider === "firebase"
      ? getFirebase
      : getS3
  )(
    a.target,
    id
  );

  if (
    raw.length <= 28 ||

    raw.length > maxBytes
  ) {
    throw Error(
      "Invalid archive length"
    );
  }

  const dec = createDecipheriv(
    "aes-256-gcm",

    secret,

    raw.subarray(0, 12)
  );

  dec.setAAD(
    Buffer.from(id)
  );

  dec.setAuthTag(
    raw.subarray(12, 28)
  );

  return Buffer.concat([
    dec.update(
      raw.subarray(28)
    ),

    dec.final()
  ]);
}

export async function archivePackage(
  db: Firestore,

  a: Archive,

  files: ReadonlyMap<string, string>
) {
  const id =
    archiveId(a);

  const scope =
    scopeKey(a.scope);

  const plain = Buffer.from(
    JSON.stringify([
      ...files
    ])
  );

  if (
    !files.size ||

    files.size > 512 ||

    plain.length + 28 > maxBytes
  ) {
    throw Error(
      "Invalid archive size"
    );
  }

  const iv =
    randomBytes(12);

  const enc = createCipheriv(
    "aes-256-gcm",

    key(a.keyId),

    iv
  );

  enc.setAAD(
    Buffer.from(id)
  );

  const encrypted =
    Buffer.concat([
      enc.update(plain),

      enc.final()
    ]);

  const raw = Buffer.concat([
    iv,

    enc.getAuthTag(),

    encrypted
  ]);

  await permit(
    db,
    a
  );

  await (
    a.target.provider === "firebase"
      ? putFirebase
      : putS3
  )(
    a.target,
    id,
    raw
  );

  if (
    !(
      await readArchive(
        db,
        a
      )
    ).equals(plain)
  ) {
    throw Error(
      "Archive comparison failed"
    );
  }

  await recordCopy(
    db,

    a.target,

    id,

    scope,

    raw.length
  );

  return {
    id,

    bytes: raw.length
  };
}
