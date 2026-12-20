import "server-only";

import {
  createHash
} from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

export class Blocked extends Error {
  constructor(
    message: string,

    readonly status = 400
  ) {
    super(message);
  }
}

export const fingerprint = (
  value: string | Buffer
) =>
  createHash("sha256")
    .update(value)
    .digest("hex");

export async function reject(
  db: Firestore,

  actor: string,

  area: "bank" | "catalogue",

  reason: string,

  digest = ""
) {
  const item = {
    actor,

    area,

    decision: "blocked",

    reason,

    digest,

    at: Date.now()
  };

  const batch = db.batch();

  batch.create(
    db.collection(
      "shieldUploadEvents"
    ).doc(),

    item
  );

  if (digest) {
    batch.set(
      db.doc(
        "shieldQuarantine/" +
        area +
        "-" +
        digest
      ),

      item
    );
  }

  await batch.commit();
}

export async function readBody(
  req: Request,

  type: string,

  limit: number
) {
  if (
    req.headers
      .get("content-type")
      ?.split(";")[0]
      .trim()
      .toLowerCase() !== type ||

    (
      req.headers.get(
        "content-encoding"
      ) ?? "identity"
    ) !== "identity"
  ) {
    throw new Blocked(
      "Unsupported request format.",

      415
    );
  }

  const size =
    req.headers.get(
      "content-length"
    );

  if (
    size !== null &&

    (
      !/^\d+$/.test(size) ||

      Number(size) > limit
    )
  ) {
    throw new Blocked(
      "Request too large.",

      413
    );
  }

  if (!req.body) {
    throw new Blocked(
      "Missing body."
    );
  }

  const reader =
    req.body.getReader();

  const buffer =
    Buffer.alloc(limit);

  let length = 0;

  try {
    while (true) {
      const {
        done,

        value
      } = await reader.read();

      if (done) {
        break;
      }

      if (
        length + value.length >
        limit
      ) {
        await reader
          .cancel()
          .catch(() => {});

        throw new Blocked(
          "Request too large.",

          413
        );
      }

      buffer.set(
        value,

        length
      );

      length += value.length;
    }
  } finally {
    reader.releaseLock();
  }

  if (
    !length ||

    (
      size !== null &&

      Number(size) !== length
    )
  ) {
    throw new Blocked(
      "Incomplete request."
    );
  }

  return buffer.subarray(
    0,

    length
  );
}

export async function readJson(
  req: Request,

  limit: number
) {
  const bytes = await readBody(
    req,

    "application/json",

    limit
  );

  try {
    const value = JSON.parse(
      new TextDecoder(
        "utf-8",

        {
          fatal: true
        }
      ).decode(bytes)
    );

    if (
      value &&

      typeof value === "object" &&

      !Array.isArray(value)
    ) {
      return value;
    }
  } catch {}

  throw new Blocked(
    "Invalid JSON."
  );
}
