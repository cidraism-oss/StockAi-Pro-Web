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
  if (
    digest &&
    !/^[a-f0-9]{64}$/.test(digest)
  ) {
    throw new Blocked(
      "Invalid fingerprint."
    );
  }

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
      item,
      {
        merge: true
      }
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
    !Number.isSafeInteger(limit) ||
    limit < 1
  ) {
    throw new Blocked(
      "Invalid request limit."
    );
  }

  const h = req.headers;

  if (
    h.get("content-type")
      ?.split(";")[0]
      .trim()
      .toLowerCase() !== type ||

    (
      h.get("content-encoding") ??
      "identity"
    ).toLowerCase() !== "identity"
  ) {
    throw new Blocked(
      "Unsupported request format.",
      415
    );
  }

  const size = h.get(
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

  if (
    !req.body ||
    req.signal.aborted
  ) {
    throw new Blocked(
      "Missing body."
    );
  }

  const buffer = Buffer.alloc(
    size === null
      ? limit
      : Number(size)
  );

  const reader =
    req.body.getReader();

  let length = 0;

  try {
    while (true) {
      const {
        done,
        value
      } = await reader.read();

      if (done) break;

      length += value.length;

      if (length > buffer.length) {
        await reader
          .cancel()
          .catch(() => {});

        throw new Blocked(
          "Request exceeds declared size.",
          413
        );
      }

      buffer.set(
        value,
        length - value.length
      );
    }
  } catch (e) {
    if (e instanceof Blocked) {
      throw e;
    }

    throw new Blocked(
      "Interrupted request."
    );
  } finally {
    reader.releaseLock();
  }

  if (
    req.signal.aborted ||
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
