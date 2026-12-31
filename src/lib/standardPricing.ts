import "server-only";

import type {
  featurePlan
} from "./featurePlan";

import {
  priceBrief,
  type Assessment
} from "./briefPricing";

import {
  classify
} from "./quotes";

import {
  advancedWebsitePlan
} from "./advancedWebsitePlan";

import {
  websitePages
} from "./websiteCapabilities";

/* ==========================================
   STOCKAI-PRO STANDARD COMMERCIAL PRICING
   ========================================== */

type Plan =
  ReturnType<typeof featurePlan>;

type Brief =
  Parameters<typeof featurePlan>[0];

type Policy = {
  engines?: string[];
  modules?: string[];
  maxPages?: number;
  minMarginBps?: number;
};

const descriptions: Record<
  string,
  string
> = {
  website:
    "Informational website with static content and standard navigation",

  apps:
    "Single-platform information app with standard screens",

  software:
    "Single-user software with standard screens",

  business:
    "Business suite limited to the listed standard modules"
};

/* ==========================================
   AUTOMATIC QUOTATION ELIGIBILITY
   ========================================== */

export function eligibility(
  b: Brief,
  plan: Plan,
  policy: Policy = {}
) {
  const base =
    descriptions[plan.engine];

  const summary = [
    base,

    ...plan.items.map(
      x => x.title
    )
  ].join(" · ");

  const maxPages =
    policy?.maxPages ?? 10;

  const enabled =
    policy?.engines ?? ["website"];

  const modules =
    policy?.modules ?? [];

  /* COMPILE CUSTOMER REQUIREMENTS */

  const text = [
    ...Object.values(b.answers),

    ...b.source.options
      .filter(
        (_, i) =>
          b.choices[i] === "include"
      )
      .map(x => x.text),

    ...b.source.followups.map(
      x => x.answer
    )
  ]
    .join(" ")
    .toLowerCase();

  const scope =
    plan.registrationRequested

      ? text.replace(
          /new domain|domain registration/g,
          ""
        )

      : text;

  /* ADVANCED WEBSITE SCOPE ASSESSMENT */

  const advanced =
    plan.engine === "website"

      ? advancedWebsitePlan(
          plan,
          scope
        )

      : null;

  const unusual =
    /custom|bespoke|api\b|sync|migration|offline|marketplace|multi[- ]tenant|real[- ]time|payment|checkout|e-?commerce|subscription|biometric|patient|medical|new domain|domain registration|third[- ]party|automation|integrat|dashboard|database|portal|workflow|booking|upload|payroll|webhook/;

  let reason = "";

  if (
    !base ||
    !Array.isArray(enabled) ||
    !enabled.includes(plan.engine)
  ) {
    reason =
      "Engine requires individual pricing";
  }

  else if (
    plan.checks.length ||
    plan.reviewLinks.length ||
    b.pending.length
  ) {
    reason =
      "Resolve integration or scope checks";
  }

  else if (
    advanced?.checks.length
  ) {
    reason =
      advanced.checks[0];
  }

  else if (
    unusual.test(scope)
  ) {
    reason =
      "Check non-standard requirements";
  }

  else if (
    !Array.isArray(modules) ||

    plan.items.some(
      x =>
        ![
          "ai",
          "voice"
        ].includes(x.id) &&

        (
          x.kind !== "CORE module" ||

          !modules.includes(x.id)
        )
    )
  ) {
    reason =
      "Verify additional modules or providers";
  }

  else if (
    !Number.isSafeInteger(maxPages) ||

    maxPages < 1 ||

    maxPages >
      (
        plan.engine === "website"
          ? 100
          : 1000
      )
  ) {
    reason =
      "Check page policy";
  }

  return {
    summary,
    maxPages,
    reason
  };
}

/* ==========================================
   CONFIRMED CUSTOMER ASSESSMENT
   ========================================== */

export function assess(
  b: Brief,
  plan: Plan,
  policy: Policy,

  input: {
    standard?: boolean;
    pages?: number;
    domain?: string;
  }
): Assessment {
  const {
    summary,
    maxPages,
    reason
  } = eligibility(
    b,
    plan,
    policy
  );

  if (
    reason ||
    input.standard !== true
  ) {
    throw Error(
      reason ||
      "Individual assessment requested"
    );
  }

  const assessment: Assessment = {
    fingerprint: b.fingerprint,

    verified: true,

    extras: [],

    rationale:
      "Customer confirmed standard package. " +
      summary
  };

  /* WEBSITE PAGE AND DOMAIN VERIFICATION */

  if (plan.engine === "website") {
    const {
      pages,
      domain
    } = input;

    if (
      !pages ||

      !Number.isSafeInteger(pages) ||

      pages < 1 ||

      pages > maxPages ||

      (
        domain !== "existing" &&
        domain !== "subdomain"
      )
    ) {
      throw Error(
        "Verify pages and domain"
      );
    }

    for (
      const m of Object
        .values(b.answers)
        .join(" ")
        .matchAll(
          /\b(\d+)\s*[- ]?pages?\b/gi
        )
    ) {
      if (Number(m[1]) !== pages) {
        throw Error(
          "Page count differs from interview"
        );
      }
    }

    if (
      !websitePages(
        b.answers.product ?? "",
        pages
      )
    ) {
      throw Error(
        "Confirm page names and order"
      );
    }

    Object.assign(
      assessment,
      {
        pages,
        domain
      }
    );

    assessment.rationale +=
      " · " +
      pages +
      " pages · " +
      domain;
  }

  return assessment;
}

/* ==========================================
   COMMERCIAL APPROVAL AND MARGIN CONTROLS
   ========================================== */

export function approval(
  result: ReturnType<typeof priceBrief>,

  threshold: number,

  minimum = 0
) {
  if (
    !Number.isSafeInteger(minimum) ||

    minimum < 0 ||

    minimum > 10000
  ) {
    throw Error(
      "Check margin policy"
    );
  }

  const decision = classify(
    result.estimate,
    threshold
  );

  /* VERIFY COMMERCIAL MARGIN */

  function low(
    price: number,
    cost: number
  ) {
    if (
      ![
        price,
        cost
      ].every(
        n =>
          Number.isSafeInteger(n) &&
          n >= 0
      )
    ) {
      throw Error("Invalid amount");
    }

    return (
      BigInt(price - cost) *
      BigInt(10000)

      <

      BigInt(price) *
      BigInt(minimum)
    );
  }

  const warnings: string[] = [];

  if (decision === "pending") {
    warnings.push(
      "Individual build exceeds threshold"
    );
  }

  if (
    low(
      result.price,
      result.cost
    )
  ) {
    warnings.push(
      "Build margin below minimum"
    );
  }

  if (
    low(
      result.monthly,
      result.runningCost
    )
  ) {
    warnings.push(
      "Monthly margin below minimum"
    );
  }

  return {
    status:
      warnings.length
        ? "pending"
        : "automatic",

    warnings
  };
}
