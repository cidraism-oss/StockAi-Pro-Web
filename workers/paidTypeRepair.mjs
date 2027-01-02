import {
  digest
} from "./paidCandidate.mjs";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   INTERNAL TYPESCRIPT REPAIR SERVICE
   ========================================== */

export function typeRepair(
  files,

  targets,

  errors,

  base
) {
  /* ========================================
     VALIDATE COMPILER DIAGNOSTICS
     ======================================== */

  if (
    !Array.isArray(errors) ||

    !errors.length ||

    errors.length > 50
  ) {
    return null;
  }

  const path =
    errors[0]?.path;

  /* ========================================
     RESTRICT REPAIRS TO APPROVED PAGE FILES
     ======================================== */

  if (
    !/^src\/app\/(?:page-\d+\/)?page\.tsx$/.test(
      path
    ) ||

    !targets.some(
      t => t.path === path
    )
  ) {
    return null;
  }

  const source =
    files.get(path);

  if (
    !source ||

    !/^import /.test(source)
  ) {
    return null;
  }

  const lines =
    source.split(/\r?\n/);

  const names =
    new Set();

  /* ========================================
     IDENTIFY SUPPORTED MISSING TYPES
     ======================================== */

  for (const e of errors) {
    if (
      e.path !== path ||

      e.code !== "TS2304" ||

      !Number.isInteger(e.line) ||

      e.line < 1
    ) {
      return null;
    }

    const line =
      lines[e.line - 1] ?? "";

    const matches = [
      ...line.matchAll(
        /:\s*(ReactNode|ReactElement|CSSProperties)\b/g
      )
    ];

    if (
      matches.length !== 1
    ) {
      return null;
    }

    names.add(
      matches[0][1]
    );
  }

  const types =
    [...names].sort();

  /* ========================================
     PREVENT DUPLICATE IMPORTS
     ======================================== */

  if (
    types.some(
      name =>
        new RegExp(
          "import[^;]*\\b" +
          name +
          "\\b"
        ).test(source)
    )
  ) {
    return null;
  }

  /* ========================================
     GENERATE TYPE-ONLY REPAIR
     ======================================== */

  const updated =
    'import type { ' +

    types.join(", ") +

    ' } from "react";\n' +

    source;

  if (
    Buffer.byteLength(updated) >
      200000
  ) {
    return null;
  }

  /* ========================================
     PRESERVE ORIGINAL WEBSITE SOURCE
     ======================================== */

  const revised =
    new Map(files);

  revised.set(
    path,

    updated
  );

  if (
    [...revised.values()].reduce(
      (n, s) =>
        n + Buffer.byteLength(s),

      0
    ) > 8000000
  ) {
    return null;
  }

  /* ========================================
     RETURN REPRODUCIBLE REPAIR PROPOSAL
     ======================================== */

  return {
    files:
      revised,

    patch: {
      path,

      types,

      original:
        digest(source),

      replacement:
        digest(updated),

      candidate:
        digest([
          base,

          [...revised]
        ])
    }
  };
}
