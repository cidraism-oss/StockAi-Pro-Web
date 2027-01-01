import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes
} from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

import type {
  Service
} from "./infrastructure";

import {
  probe
} from "./infrastructureChecks";

async function health(
  base: string,
  token: string,
  service: Service,
  signal: AbortSignal,
  model?: string
) {
  const url = new URL(base);

  url.pathname =
    url.pathname.replace(/\/+$/, "") +
    "/health";

  const res = await fetch(url, {
    signal,

    cache: "no-store",

    redirect: "error",

    headers: {
      Authorization:
        "Bearer " + token,

      Accept:
        "application/json"
    }
  });

  if (
    res.status !== 200 ||
    !res.body
  ) {
    await res.body?.cancel();

    return false;
  }

  const reader =
    res.body.getReader();

  let size = 0;

  const chunks: Uint8Array[] = [];

  try {
    while (true) {
      const {
        done,
        value
      } = await reader.read();

      if (done) break;

      size += value.length;

      if (size > 8192) {
        await reader.cancel();

        return false;
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const data = JSON.parse(
    Buffer.concat(
      chunks
    ).toString("utf8")
  );

  return (
    data?.ready === true &&

    data.service === service &&

    (
      !model ||
      data.model === model
    )
  );
}

function keyCheck(
  hex: string
) {
  const key = Buffer.from(
    hex,
    "hex"
  );

  const iv = randomBytes(12);

  const sample = randomBytes(32);

  const enc = createCipheriv(
    "aes-256-gcm",
    key,
    iv
  );

  const sealed = Buffer.concat([
    enc.update(sample),
    enc.final()
  ]);

  const dec = createDecipheriv(
    "aes-256-gcm",
    key,
    iv
  );

  dec.setAuthTag(
    enc.getAuthTag()
  );

  return Buffer.concat([
    dec.update(sealed),
    dec.final()
  ]).equals(sample);
}

const sha = (
  s: string
) =>
  createHash("sha256")
    .update(s)
    .digest("hex");

const sign = (
  key: string | Buffer,
  s: string
) =>
  createHmac("sha256", key)
    .update(s)
    .digest();

async function bucketCheck(
  v: Readonly<Record<string, string>>,
  signal: AbortSignal
) {
  const url = new URL(
    v.WEBSITE_S3_URL
  );

  const bucket =
    v.WEBSITE_S3_BUCKET;

  const region =
    v.WEBSITE_S3_REGION;

  if (
    url.pathname !== "/" ||

    !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(
      bucket
    ) ||

    !/^[a-z0-9-]+$/.test(
      region
    )
  ) {
    return false;
  }

  url.pathname = "/" + bucket;

  const at = new Date()
    .toISOString()
    .replace(
      /[-:]|\.\d{3}/g,
      ""
    );

  const day = at.slice(0, 8);

  const scope =
    day +
    "/" +
    region +
    "/s3/aws4_request";

  const empty = sha("");

  const names =
    "host;x-amz-content-sha256;x-amz-date";

  const headers =
    "host:" +
    url.host +
    "\nx-amz-content-sha256:" +
    empty +
    "\nx-amz-date:" +
    at +
    "\n";

  const canonical = [
    "HEAD",
    url.pathname,
    "",
    headers,
    names,
    empty
  ].join("\n");

  const input = [
    "AWS4-HMAC-SHA256",
    at,
    scope,
    sha(canonical)
  ].join("\n");

  const dateKey = sign(
    "AWS4" +
      v.WEBSITE_S3_SECRET_KEY,
    day
  );

  const signingKey = sign(
    sign(
      sign(dateKey, region),
      "s3"
    ),
    "aws4_request"
  );

  const auth =
    "AWS4-HMAC-SHA256 Credential=" +
    v.WEBSITE_S3_ACCESS_KEY +
    "/" +
    scope +
    ", SignedHeaders=" +
    names +
    ", Signature=" +
    sign(
      signingKey,
      input
    ).toString("hex");

  const res = await fetch(
    url,
    {
      method: "HEAD",

      signal,

      cache: "no-store",

      redirect: "error",

      headers: {
        Authorization: auth,

        "x-amz-date": at,

        "x-amz-content-sha256":
          empty
      }
    }
  );

  return res.status === 200;
}

export function checkService(
  db: Firestore,
  s: Service
) {
  switch (s) {
    case "workers":
      return probe(
        db,
        s,
        (v, a) =>
          health(
            v.WEBSITE_POOL_URL,
            v.WEBSITE_POOL_TOKEN,
            s,
            a
          )
      );

    case "localAI":
      return probe(
        db,
        s,
        (v, a) =>
          health(
            v.WEBSITE_LOCAL_AI_URL,
            v.WEBSITE_LOCAL_AI_TOKEN,
            s,
            a,
            v.WEBSITE_LOCAL_AI_MODEL
          )
      );

    case "training":
      return probe(
        db,
        s,
        (v, a) =>
          health(
            v.WEBSITE_TRAINING_URL,
            v.WEBSITE_TRAINING_TOKEN,
            s,
            a
          )
      );

    case "replica":
      return probe(
        db,
        s,
        (v, a) =>
          health(
            v.WEBSITE_REPLICA_URL,
            v.WEBSITE_REPLICA_TOKEN,
            s,
            a
          )
      );

    case "storage":
      return probe(
        db,
        s,
        bucketCheck
      );

    case "backups":
      return probe(
        db,
        s,
        async v =>
          keyCheck(
            v.WEBSITE_BACKUP_KEY
          )
      );
  }
}
