import {
  verifySource
} from "../src/lib/releaseSource.mjs";

/* ==========================================
   STOCKAI CORE
   PRODUCTION WEBSITE SOURCE VALIDATION
   ========================================== */

export function productionFiles(
  source,
  chunks,
  pages,
  api
) {
  /* VERIFY LIVE RELEASE FORMAT */

  if (
    source.mode !== "live" ||

    source.format !== "approved-source-v1"
  ) {
    throw Error(
      "Invalid release"
    );
  }

  /* ========================================
     VERIFY APPROVED SOURCE INTEGRITY
     ======================================== */

  const entries = verifySource(
    source,

    chunks,

    true
  );

  const data = Buffer.concat(
    chunks
  );

  const files = new Map();

  let offset = 0;

  /* ========================================
     RECONSTRUCT PRODUCTION WEBSITE FILES
     ======================================== */

  for (
    const {
      path,
      size
    } of entries
  ) {
    const text = data.toString(
      "utf8",

      offset,

      offset + size
    );

    offset += size;

    /* ======================================
       DETECT PREVIEW-ONLY FUNCTIONALITY
       ====================================== */

    if (
      path.startsWith("src/") &&

      /\b(?:localhost|127\.0\.0\.1|__Host-preview|STOCKAI_PREVIEW_DOMAIN)\b|\/_open\b|["']?\bdemo["']?\s*:\s*true\b|\bexport\s+(?:async\s+)?function\s+preview\s*\(/i.test(
        text
      )
    ) {
      throw Error(
        "Preview-only code needs review"
      );
    }

    files.set(
      path,

      text
    );
  }

  /* ========================================
     VERIFY MANDATORY WEBSITE COMPONENTS
     ======================================== */

  if (
    !files.has(
      "src/app/page.tsx"
    ) ||

    !files.has(
      "tests/website.test.ts"
    ) ||

    files.get(
      api.widgetPath
    ) !== api.widget ||

    !api.mounted(
      files.get(
        "src/app/layout.tsx"
      ) ?? ""
    ) ||

    files.get(
      api.brainPath
    ) !== api.demoSource(
      api.brainPath,

      pages
    ) ||

    files.get(
      api.apiPath
    ) !== api.demoSource(
      api.apiPath,

      pages
    ) ||

    api.inspectSources(
      files
    ).length
  ) {
    throw Error(
      "Production source needs review"
    );
  }

  /* RETURN VERIFIED PRODUCTION SOURCE */

  return files;
}
