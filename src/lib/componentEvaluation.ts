import "server-only";

import {
  digest,
  fingerprint,
  sameScope,
  type Scope
} from "./knowledgePrivacy";

/* ==========================================
   STOCKAI-CORE COMPONENT EVALUATION
   ========================================== */

/* VERIFY SUCCESSFULLY COMPLETED DEVELOPMENT */

export function passed(
  s: Scope,

  job:
    | Record<string, any>
    | undefined,

  patches: unknown
) {
  const r =
    job?.workflow?.receipts;

  return (
    Array.isArray(patches) &&

    patches.length === 0 &&

    job?.engine === "website" &&

    job.status === "completed" &&

    sameScope(
      s,
      job.scope
    ) &&

    job.workflow?.version === 1 &&

    [
      "plan",
      "design",
      "assistant",
      "voice",
      "tests",
      "isolation"
    ].every(
      k =>
        typeof r?.[k] === "string" &&
        !!r[k].trim()
    ) &&

    /^source-v1-[a-f0-9]{64}$/.test(
      r.generate
    ) &&

    /^package-v1-[a-f0-9]{64}$/.test(
      r.packageDemo
    )
  );
}

/* ==========================================
   VERIFY REUSABLE SOURCE COMPONENT
   ========================================== */

export function reusable(
  file:
    | Record<string, unknown>
    | undefined,

  path: string,

  key: string
) {
  if (
    !fingerprint(key) ||

    file?.status !== "complete" ||

    file.path !== path ||

    file.fingerprint !== key ||

    typeof file.source !== "string" ||

    !file.source.trim() ||

    file.digest !== digest(file.source)
  ) {
    return null;
  }

  return file.source;
}
