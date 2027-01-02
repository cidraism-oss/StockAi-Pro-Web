import {
  digest
} from "./paidCandidate.mjs";

import {
  diagnostics,

  repairTypes,

  emitted
} from "./paidRepairRules.mjs";

export function typeRepair(
  files,

  targets,

  errors,

  base
) {
  const issues =
    diagnostics(errors);

  const path =
    issues[0]?.path;

  if (
    !path ||

    !/^src\/app\/(?:page-(?:[2-9]|[1-9]\d|100)\/)?page\.tsx$/.test(
      path
    ) ||

    !Array.isArray(targets) ||

    targets.filter(
      t => t?.path === path
    ).length !== 1 ||

    issues.some(
      e => e.path !== path
    )
  ) {
    return null;
  }

  const source =
    files.get(path);

  if (
    typeof source !== "string" ||

    Buffer.byteLength(source) >
      200000 ||

    !/^import /.test(source)
  ) {
    return null;
  }

  const types =
    repairTypes(
      source,

      issues
    );

  if (!types) {
    return null;
  }

  const named =
    types.filter(
      t => t !== "React"
    );

  const imports = [];

  if (
    types.includes("React")
  ) {
    imports.push(
      'import type * as React from "react";'
    );
  }

  if (named.length) {
    imports.push(
      'import type { ' +

      named.join(", ") +

      ' } from "react";'
    );
  }

  const updated =
    imports.join("\n") +

    "\n" +

    source;

  if (
    Buffer.byteLength(updated) >
    200000
  ) {
    return null;
  }

  const before =
    emitted(source);

  if (
    before === null ||

    before !== emitted(updated)
  ) {
    return null;
  }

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
