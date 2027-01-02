import {
  digest,

  unpack
} from "./paidCandidate.mjs";

import {
  typeRepair
} from "./paidTypeRepair.mjs";

export function reviewId(c) {
  return digest([
    c.key,

    c.state,

    c.checkedAt,

    c.image,

    c.digest,

    c.planDigest,

    c.draftDigest,

    c.repair?.candidate ?? null,

    c.repair?.path ?? null,

    c.repair?.types ?? null
  ]);
}

export function previewPackage(
  c,

  files,

  targets,

  expected
) {
  if (
    c.checkedDigest !== c.digest ||

    digest([
      c.base,

      [...files]
    ]) !== c.digest ||

    !/^[a-f0-9]{64}$/.test(
      c.image
    ) ||

    !Number.isSafeInteger(
      c.checkedAt
    ) ||

    c.executionAuthorised !== false ||

    c.deploymentAuthorised !== false
  ) {
    throw Error(
      "Invalid check"
    );
  }

  let output =
    files;

  let checksum =
    c.digest;

  if (
    c.state === "repair_review"
  ) {
    const r =
      c.repair;

    if (
      !r ||

      r.approved !== false ||

      r.passed !== true ||

      !Array.isArray(r.errors) ||

      r.errors.length ||

      expected !== reviewId(c)
    ) {
      throw Error(
        "Refresh repair"
      );
    }

    const fix =
      typeRepair(
        files,

        targets,

        c.issues,

        c.base
      );

    if (
      !fix ||

      [
        "path",

        "original",

        "replacement",

        "candidate"
      ].some(
        k =>
          fix.patch[k] !== r[k]
      ) ||

      digest(fix.patch.types) !==
        digest(r.types)
    ) {
      throw Error(
        "Repair changed"
      );
    }

    output =
      fix.files;

    checksum =
      r.candidate;

  } else if (
    c.state !== "checks_passed" ||

    c.repair ||

    expected !== null
  ) {
    throw Error(
      "Not cleared"
    );
  }

  if (
    digest([
      c.base,

      [...output]
    ]) !== checksum
  ) {
    throw Error(
      "Package changed"
    );
  }

  const entries =
    [...output].map(
      ([path, text]) => ({
        path,

        size:
          Buffer.byteLength(text),

        digest:
          digest(text)
      })
    );

  const bytes =
    Buffer.from(
      [...output.values()].join("")
    );

  const parts = [];

  for (
    let i = 0;
    i < bytes.length;
    i += 400000
  ) {
    parts.push(
      bytes.subarray(
        i,

        i + 400000
      )
    );
  }

  const manifest = {
    base:
      c.base,

    count:
      parts.length,

    bytes:
      bytes.length,

    entries,

    digest:
      checksum
  };

  const restored =
    unpack(
      manifest,

      parts
    );

  if (
    restored.size !== output.size ||

    [...output].some(
      ([path, text]) =>
        restored.get(path) !== text
    )
  ) {
    throw Error(
      "Preview verification failed"
    );
  }

  return {
    manifest,

    parts
  };
}
