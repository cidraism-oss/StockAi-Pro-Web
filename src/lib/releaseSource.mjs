import {
  hash
} from "./previewAccess.mjs";

/* ==========================================
   STOCKAI CORE
   PRODUCTION WEBSITE SOURCE VERIFICATION
   ========================================== */

export function verifySource(
  source,
  chunks,
  original
) {
  const {
    base,
    digest,
    bytes,
    count
  } = source;

  const entries = original
    ? source.entries
    : source.manifest;

  /* ========================================
     VALIDATE WEBSITE PACKAGE MANIFEST
     ======================================== */

  if (
    !/^source-v1-[a-f0-9]{64}$/.test(
      base
    ) ||

    !Number.isSafeInteger(bytes) ||

    bytes < 1 ||

    bytes > 8000000 ||

    count !== Math.ceil(
      bytes / 400000
    ) ||

    chunks.length !== count ||

    !Array.isArray(entries) ||

    !entries.length ||

    entries.length > 512
  ) {
    throw Error(
      "Invalid source manifest"
    );
  }

  /* ========================================
     RECONSTRUCT WEBSITE SOURCE
     ======================================== */

  const data = Buffer.concat(
    chunks.map(
      (part, i) => {
        if (
          !Buffer.isBuffer(part) ||

          part.length !== Math.min(
            400000,

            bytes - i * 400000
          )
        ) {
          throw Error(
            "Damaged source chunk"
          );
        }

        return part;
      }
    )
  );

  const files = new Map();

  let offset = 0;

  /* ========================================
     VERIFY INDIVIDUAL WEBSITE FILES
     ======================================== */

  const manifest = entries.map(
    ({
      path,
      size,
      digest: fileHash
    }) => {
      /* VERIFY FILE PATH AND SIZE */

      if (
        typeof path !== "string" ||

        path.length > 300 ||

        files.has(path) ||

        !/^(package\.json|tsconfig\.json|(?:src|tests)\/(?:[\w-]+\/)*[\w.-]+\.(?:tsx?|css))$/.test(
          path
        ) ||

        !Number.isSafeInteger(size) ||

        size < 0 ||

        size > 200000 ||

        offset + size > bytes
      ) {
        throw Error(
          "Invalid file entry"
        );
      }

      const part = data.subarray(
        offset,

        offset + size
      );

      offset += size;

      /* VERIFY SOURCE ENCODING */

      const text =
        part.toString("utf8");

      const checksum = hash(
        JSON.stringify(text)
      );

      /* VERIFY ORIGINAL FILE INTEGRITY */

      if (
        text.includes("\0") ||

        !Buffer.from(text).equals(part) ||

        (
          original &&
          checksum !== fileHash
        )
      ) {
        throw Error(
          "Damaged file"
        );
      }

      /* REGISTER VERIFIED SOURCE */

      files.set(
        path,
        text
      );

      return {
        path,

        size,

        digest: checksum
      };
    }
  );

  /* ========================================
     VERIFY COMPLETE APPROVED WEBSITE
     ======================================== */

  if (
    offset !== bytes ||

    hash(
      JSON.stringify([
        base,

        [...files]
      ])
    ) !== digest
  ) {
    throw Error(
      "Source differs from approved version"
    );
  }

  /* RETURN VERIFIED PRODUCTION MANIFEST */

  return manifest;
}
