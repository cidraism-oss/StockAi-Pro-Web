import "server-only";

/* ==========================================
   STOCKAI-PRO CENTRAL SECURITY POLICY
   ========================================== */

/*
   Initial request limits per customer
   per sixty-second window.
*/

export const limits = {
  build: 60,

  preview: 12,

  assistant: 30,

  voice: 60,

  images: 20
};

export type Area =
  keyof typeof limits;

/* ==========================================
   SECURITY CONFIGURATION STRUCTURE
   ========================================== */

export type Policy = {
  version: number;

  mode:
    | "monitor"
    | "enforce";

  limits:
    typeof limits;

  requireScan:
    boolean;
};

/* ==========================================
   DEFAULT SECURITY CONFIGURATION
   ========================================== */

export const defaults: Policy = {
  version:
    0,

  mode:
    "monitor",

  limits,

  requireScan:
    false
};

/* ==========================================
   VALIDATE SECURITY POLICY
   ========================================== */

export function policy(
  raw: unknown
): Policy {
  /*
     Use initial defaults when configuration
     has not yet been created.
  */

  if (raw === undefined) {
    return defaults;
  }

  const p = raw as Policy;

  if (
    !p ||

    typeof p !== "object" ||

    Array.isArray(p) ||

    Object.keys(p).some(
      k => !Object.hasOwn(defaults, k)
    ) ||

    !Number.isSafeInteger(p.version) ||

    p.version < 1 ||

    (
      p.mode !== "monitor" &&
      p.mode !== "enforce"
    ) ||

    typeof p.requireScan !== "boolean" ||

    !p.limits ||

    typeof p.limits !== "object" ||

    Array.isArray(p.limits) ||

    Object.keys(p.limits).length !==
      Object.keys(limits).length
  ) {
    throw Error(
      "Invalid security policy"
    );
  }

  /* ========================================
     VALIDATE INDIVIDUAL REQUEST LIMITS
     ======================================== */

  for (
    const k of
      Object.keys(limits) as Area[]
  ) {
    const n = p.limits[k];

    if (
      !Object.hasOwn(p.limits, k) ||

      !Number.isSafeInteger(n) ||

      n < 1 ||

      n > 600
    ) {
      throw Error(
        "Invalid request limit"
      );
    }
  }

  return p;
}

/* ==========================================
   WEBSITE ENGINE PROTECTED OPERATIONS
   ========================================== */

export function area(
  path: string,

  method: string
): Area | null {
  /*
     Apply these limits to operations
     that can modify data or consume
     development resources.
  */

  if (
    ![
      "POST",
      "PUT",
      "PATCH",
      "DELETE"
    ].includes(method)
  ) {
    return null;
  }

  switch (
    path.replace(/\/+$/, "")
  ) {
    /* WEBSITE BRIEFS AND QUOTATIONS */

    case "/api/portal/interview":

    case "/api/portal/interview/analysis":

    case "/api/portal/brief":

    case "/api/portal/estimate":

    case "/api/portal/accept":

      return "build";

    /* WEBSITE PREVIEWS AND REVIEWS */

    case "/api/portal/website-review":

    case "/api/portal/website-preview-request":

      return "preview";

    /* CUSTOMER AI ASSISTANT */

    case "/api/portal/assistant":

      return "assistant";

    /* CUSTOMER VOICE CONTROL */

    case "/api/portal/voice-command":

      return "voice";

    /* PRODUCT IMAGE UPLOADS */

    case "/api/portal/product-images":

      return "images";

    /* OTHER OPERATIONS */

    default:

      return null;
  }
}
