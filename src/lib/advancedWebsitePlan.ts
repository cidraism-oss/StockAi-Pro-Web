import type {
  featurePlan
} from "./featurePlan";

import {
  websiteCapability
} from "./websiteCapabilities";

/* ==========================================
   STOCKAI-CORE ADVANCED WEBSITE PLANNING
   ========================================== */

type Plan =
  ReturnType<typeof featurePlan>;

/* INDUSTRY AND DEVELOPMENT CATEGORIES */

const categories = {
  reservations:
    /\b(hotels?|accommodation|reservations?|appointments?|bookings?)\b/i,

  listings:
    /\b(real estate|propert(?:y|ies)|listings?)\b/i,

  recruitment:
    /\b(recruitment|vacancies|job board|applicants?)\b/i,

  memberships:
    /\b(memberships?|subscriptions?)\b/i,

  learning:
    /\b(courses?|e-learning|lessons?)\b/i,

  marketplace:
    /\b(marketplaces?|multi[- ]vendor|split payments?)\b/i,

  restaurant:
    /\b(restaurants?|menu ordering|takeaways?)\b/i,

  quotations:
    /\b(quotation calculator|instant quotes?|quote builder)\b/i,

  portals:
    /\b(portals?|dashboards?|customer accounts?)\b/i,

  workflows:
    /\b(workflows?|automation|webhooks?|approval flows?)\b/i
};

/* ==========================================
   ANALYSE ADVANCED WEBSITE REQUIREMENTS
   ========================================== */

export function advancedWebsitePlan(
  plan: Plan,
  text: string
) {
  const ids = new Set(
    plan.items.map(item => item.id)
  );

  const suggested = Object.entries(
    categories
  )
    .filter(
      ([, re]) => re.test(text)
    )
    .map(
      ([k]) => k
    );

  const checks = new Set(plan.checks);

  if (plan.reviewLinks.length) {
    checks.add(
      "Review external connections"
    );
  }

  if (ids.size !== plan.items.length) {
    checks.add(
      "Check duplicate modules"
    );
  }

  /* VERIFY MODULE COMPATIBILITY */

  const modules = plan.items.map(
    item => {
      const capability =
        item.kind === "CORE module"

          ? "core"

          : websiteCapability(
              item.id,
              item.kind
            );

      if (capability === "review") {
        checks.add(
          "Confirm support for " +
          item.id
        );
      }

      for (const dep of item.dependencies) {
        if (!ids.has(dep)) {
          checks.add(
            "Verify dependency " +

            dep +

            " for " +

            item.id
          );
        }
      }

      return {
        id: item.id,
        capability
      };
    }
  );

  /* PAYMENT WORKFLOW REVIEW */

  if (
    ids.has("payments") &&
    !ids.has("shop")
  ) {
    checks.add(
      "Confirm standalone payment workflow"
    );
  }

  if (
    suggested.includes("marketplace")
  ) {
    checks.add(
      "Verify vendor settlement and commissions"
    );
  }

  /* COMPLEX DEVELOPMENT REQUIREMENTS */

  const complex =
    /\b(?:custom|bespoke|api|sync|migration|offline|multi[- ]tenant|real[- ]time|payments?|checkout|e-?commerce|biometric|patient|medical|new domain|domain registration|third[- ]party|integrations?|integrate|database|uploads?|payroll)\b/i;

  if (complex.test(text)) {
    checks.add(
      "Check non-standard requirements"
    );
  }

  return {
    suggested,
    modules,
    checks: [...checks]
  };
}
