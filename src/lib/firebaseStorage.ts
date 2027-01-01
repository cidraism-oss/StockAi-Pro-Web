import "server-only";

import {
  getApp
} from "firebase-admin/app";

import {
  getStorage
} from "firebase-admin/storage";

import {
  digest
} from "./knowledgePrivacy";

import {
  maxBytes,
  objectPath,
  type Target
} from "./storageUsage";

function bucketName() {
  const name =
    process.env.FIREBASE_STORAGE_BUCKET;

  if (
    !name ||

    !/^[a-z0-9][a-z0-9._-]{1,220}[a-z0-9]$/.test(
      name
    )
  ) {
    throw Error(
      "Firebase bucket unavailable"
    );
  }

  return name;
}

export function firebaseTarget(): Target {
  return {
    provider: "firebase",

    location:
      digest(bucketName())
  };
}

function file(
  t: Target,

  id: string
) {
  if (
    t.provider !== "firebase" ||

    t.location !==
      firebaseTarget().location
  ) {
    throw Error(
      "Firebase target changed"
    );
  }

  return getStorage(
    getApp("stockai-web")
  )
    .bucket(
      bucketName()
    )
    .file(
      objectPath(id)
    );
}

export async function putFirebase(
  t: Target,

  id: string,

  data: Buffer
) {
  if (
    !data.length ||

    data.length > maxBytes
  ) {
    throw Error(
      "Invalid archive"
    );
  }

  try {
    await file(
      t,
      id
    ).save(
      data,

      {
        resumable: false,

        validation: "crc32c",

        preconditionOpts: {
          ifGenerationMatch: 0
        },

        metadata: {
          contentType:
            "application/octet-stream",

          cacheControl:
            "private, no-store"
        }
      }
    );
  } catch (e) {
    if (
      (
        e as {
          code?: number;
        }
      )?.code !== 412
    ) {
      throw e;
    }
  }
}

export async function getFirebase(
  t: Target,

  id: string
) {
  const stream = file(
    t,
    id
  ).createReadStream({
    validation: "crc32c",

    decompress: false
  });

  const chunks: Buffer[] = [];

  let size = 0;

  try {
    for await (
      const chunk of stream
    ) {
      size += chunk.length;

      if (size > maxBytes) {
        throw Error(
          "Archive too large"
        );
      }

      chunks.push(chunk);
    }
  } finally {
    stream.destroy();
  }

  if (!size) {
    throw Error(
      "Empty archive"
    );
  }

  return Buffer.concat(
    chunks,
    size
  );
}
