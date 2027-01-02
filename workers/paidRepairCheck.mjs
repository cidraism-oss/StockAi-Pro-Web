import {
  typeRepair
} from "./paidTypeRepair.mjs";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   AUTOMATED REPAIR VALIDATION
   ========================================== */

/* ==========================================
   NORMALISE COMPILER DIAGNOSTICS
   ========================================== */

export function diagnostics(
  errors
) {
  if (
    !Array.isArray(errors) ||

    !errors.length ||

    errors.length > 50
  ) {
    return [];
  }

  const output = [];

  for (const e of errors) {
    if (
      typeof e?.path !== "string" ||

      e.path.length > 300 ||

      typeof e.code !== "string" ||

      !/^TS\d{3,6}$/.test(
        e.code
      ) ||

      !Number.isSafeInteger(e.line) ||

      e.line < 1
    ) {
      return [];
    }

    output.push({
      path:
        e.path,

      code:
        e.code,

      line:
        e.line
    });
  }

  return output;
}

/* ==========================================
   GENERATE AND TEST INTERNAL REPAIR
   ========================================== */

export async function checkRepair(
  files,

  targets,

  errors,

  base,

  runner,

  signal
) {
  const issues =
    diagnostics(errors);

  /* ========================================
     ATTEMPT INTERNAL SOURCE REPAIR
     ======================================== */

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

  /* ========================================
     RETEST MODIFIED WEBSITE SOURCE
     ======================================== */

  const result = await runner({
    files:
      fix.files,

    digest:
      fix.patch.candidate,

    signal
  });

  signal.throwIfAborted();

  /* ========================================
     VALIDATE REPAIR TEST RESULT
     ======================================== */

  const clean =
    result?.digest ===
      fix.patch.candidate &&

    result.passed === true &&

    Array.isArray(
      result.errors
    ) &&

    result.errors.length === 0;

  /* ========================================
     RECORD REPAIR OUTCOME
     ======================================== */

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
