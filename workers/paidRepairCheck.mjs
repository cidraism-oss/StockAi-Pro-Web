import {
  digest
} from "./paidCandidate.mjs";

import {
  diagnostics
} from "./paidRepairRules.mjs";

import {
  typeRepair
} from "./paidTypeRepair.mjs";

export {
  diagnostics
};

export async function checkRepair(
  files,

  targets,

  errors,

  base,

  runner,

  signal
) {
  signal.throwIfAborted();

  const issues =
    diagnostics(errors);

  const fix =
    typeRepair(
      files,

      targets,

      issues,

      base
    );

  if (!fix) {
    return {
      state:
        "checks_failed",

      issues
    };
  }

  signal.throwIfAborted();

  const candidate =
    fix.patch.candidate;

  const result =
    await runner({
      files:
        fix.files,

      digest:
        candidate,

      signal
    });

  signal.throwIfAborted();

  const clean =
    result?.digest === candidate &&

    result.passed === true &&

    Array.isArray(
      result.errors
    ) &&

    result.errors.length === 0 &&

    digest([
      base,

      [...fix.files]
    ]) === candidate;

  return {
    state:
      clean

        ? "repair_review"

        : "checks_failed",

    issues,

    repair: {
      ...fix.patch,

      passed:
        clean,

      approved:
        false,

      errors:
        diagnostics(
          result?.errors
        )
    }
  };
}
