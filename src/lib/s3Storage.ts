import "server-only";

import {
  createHmac,
  createHash
} from "node:crypto";

import {
  resolveService
} from "./infrastructureSecrets";

import {
  digest
} from "./knowledgePrivacy";

import {
  objectPath,
  maxBytes,
  type Target
} from "./storageUsage";

function settings() {
  const v =
    resolveService("storage");

  if (!v) {
    throw Error(
      "Storage unavailable"
    );
  }

  const url = new URL(
    v.WEBSITE_S3_URL
  );

  const region =
    v.WEBSITE_S3_REGION;

  const bucket =
    v.WEBSITE_S3_BUCKET;

  if (
    url.pathname !== "/" ||

    !/^[a-z0-9-]+$/.test(
      region
    ) ||

    !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(
      bucket
    ) ||

    bucket.includes("..")
  ) {
    throw Error(
      "Invalid S3 target"
    );
  }

  return {
    url,

    region,

    bucket,

    v,

    location:
      digest([
        url.origin,
        region,
        bucket
      ])
  };
}

export function s3Target(): Target {
  return {
    provider: "s3",

    location:
      settings().location
  };
}

const sha = (
  s: string | Buffer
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

async function send(
  t: Target,

  id: string,

  data?: Buffer
) {
  const {
    url,

    region,

    bucket,

    v,

    location
  } = settings();

  if (
    t.provider !== "s3" ||

    t.location !== location
  ) {
    throw Error(
      "S3 target changed"
    );
  }

  url.pathname =
    "/" +
    bucket +
    "/" +
    objectPath(id);

  const method =
    data ? "PUT" : "GET";

  const payload =
    sha(data ?? "");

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

  const headers: Record<
    string,
    string
  > = {
    "x-amz-date":
      at,

    "x-amz-content-sha256":
      payload
  };

  if (data) {
    headers["if-none-match"] = "*";
  }

  const signed: Record<
    string,
    string
  > = {
    host: url.host,

    ...headers
  };

  const keys =
    Object.keys(signed).sort();

  const names =
    keys.join(";");

  const lines = keys
    .map(
      k =>
        k +
        ":" +
        signed[k] +
        "\n"
    )
    .join("");

  const canonical = [
    method,

    url.pathname,

    "",

    lines,

    names,

    payload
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

  const key = sign(
    sign(
      sign(
        dateKey,
        region
      ),

      "s3"
    ),

    "aws4_request"
  );

  headers.Authorization =
    "AWS4-HMAC-SHA256 Credential=" +

    v.WEBSITE_S3_ACCESS_KEY +

    "/" +

    scope +

    ", SignedHeaders=" +

    names +

    ", Signature=" +

    sign(
      key,
      input
    ).toString("hex");

  return fetch(
    url,

    {
      method,

      headers,

      cache: "no-store",

      redirect: "error",

      signal:
        AbortSignal.timeout(30000),

      body: data
        ? new Uint8Array(data)
        : undefined
    }
  );
}

export async function putS3(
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

  const res = await send(
    t,
    id,
    data
  );

  await res.body?.cancel();

  if (
    res.status !== 200 &&
    res.status !== 412
  ) {
    throw Error(
      "S3 write failed"
    );
  }
}

export async function getS3(
  t: Target,

  id: string
) {
  const res = await send(
    t,
    id
  );

  if (
    res.status !== 200 ||

    !res.body ||

    res.headers.has(
      "content-encoding"
    )
  ) {
    await res.body?.cancel();

    throw Error(
      "S3 read failed"
    );
  }

  const reader =
    res.body.getReader();

  const chunks: Uint8Array[] = [];

  let size = 0;

  try {
    while (true) {
      const {
        done,
        value
      } = await reader.read();

      if (done) break;

      size += value.length;

      if (size > maxBytes) {
        await reader.cancel();

        throw Error(
          "Archive too large"
        );
      }

      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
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
