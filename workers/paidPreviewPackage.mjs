import {
  digest,
  unpack
} from "./paidCandidate.mjs";

import {
  typeRepair
} from "./paidTypeRepair.mjs";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   VERIFIED REVISION PREVIEW PACKAGES
   ========================================== */

/* ==========================================
   GENERATE UNIQUE REPAIR REVIEW IDENTITY
   ========================================== */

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

/* ==========================================
   PREPARE VERIFIED CUSTOMER PREVIEW
   ========================================== */

export function previewPackage(
  c,

  files,

  targets,

  expected
) {
  /* ========================================
     VERIFY TESTED SOURCE IDENTITY
     ======================================== */

  if (
    c.checkedDigest !== c.digest ||

    digest([
      c.base,

      [...files]
    ]) !== c.digest ||

    !/^[a-f0-9]{64}$/.test(c.image) ||

    !Number.isSafeInteger(c.checkedAt) ||

    c.executionAuthorised !== false ||

    c.deploymentAuthorised !== false
  ) {
    throw Error(
      "Invalid check"
    );
  }

  let output = files;

  let checksum = c.digest;

  /* ========================================
     RECONSTRUCT TESTED AUTOMATIC REPAIR
     ======================================== */

  if (c.state === "repair_review") {
    const r = c.repair;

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

    const fix = typeRepair(
      files,

      targets,

      c.issues,

      c.base
    );

    /* ======================================
       VERIFY EXACT REPAIR CONTENT
       ====================================== */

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

    output = fix.files;

    checksum = r.candidate;

  /* ========================================
     ACCEPT CLEAN BUILD WITHOUT REPAIR
     ======================================== */

  } else if (
    c.state !== "checks_passed" ||

    c.repair ||

    expected !== null
  ) {
    throw Error(
      "Not cleared"
    );
  }

  /* ========================================
     GENERATE COMPLETE PREVIEW MANIFEST
     ======================================== */

  const entries = [...output].map(
    ([path, text]) => ({
      path,

      size:
        Buffer.byteLength(text),

      digest:
        digest(text)
    })
  );

  const bytes = Buffer.from(
    [...output.values()].join("")
  );

  const parts = [];

  /* ========================================
     SPLIT VERIFIED PACKAGE INTO CHUNKS
     ======================================== */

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

  /* ========================================
     FINAL PACKAGE INTEGRITY CHECK
     ======================================== */

  unpack(
    manifest,

    parts
  );

  return {
    manifest,

    parts
  };
}
