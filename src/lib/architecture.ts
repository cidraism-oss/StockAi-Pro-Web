import {
  websiteCapability,
  websitePages
} from "./websiteCapabilities";

import {
  featurePlan,
  quotedFinance
} from "./featurePlan";

import {
  financialModule,
  modules as definitions
} from "./databaseSchema";

type Input = {
  brief: Parameters<typeof featurePlan>[0];
  quoted: string[];
  pages: number | null;
  domain: string | null;
  finance: string[];

  advice: {
    summary: string;
    steps: string[];
    questions: string[];
  };
};

const targets: Record<string, string> = {
  website: "Responsive website",
  apps: "Mobile app",
  software: "Desktop application",
  business: "Business workspace"
};

export function architecture({
  brief,
  quoted,
  pages,
  domain,
  finance,
  advice
}: Input) {
  const plan = featurePlan(brief);

  const { engine, items } = plan;

  const web = engine === "website";

  const ids = new Set(quoted);

  if (
    !Object.hasOwn(targets, engine) ||
    !ids.has(engine) ||
    ids.size !== quoted.length ||
    !ids.has("ai") ||
    !ids.has("voice") ||
    ids.has("domain") ||
    items.some(item => !ids.has(item.id)) ||
    brief.status !== "Customer confirmed" ||
    brief.pending.length ||
    !Array.isArray(advice.steps) ||
    !advice.steps.length ||
    advice.steps.some(
      step =>
        typeof step !== "string" ||
        !step.trim()
    ) ||
    !Array.isArray(advice.questions) ||
    advice.questions.length
  ) {
    throw Error("Unconfirmed design inputs");
  }

  if (
    web &&
    (
      (
        ids.has("domainRegistration") &&
        domain !== "existing"
      ) ||
      !pages ||
      !Number.isSafeInteger(pages) ||
      pages < 1 ||
      pages > 100 ||
      ![
        "existing",
        "subdomain"
      ].includes(domain ?? "") ||
      ids.has("subdomain") !==
        (domain === "subdomain") ||
      ids.has("extraPage") !== (pages > 4)
    )
  ) {
    throw Error("Check website scope");
  }

  if (
    JSON.stringify(quotedFinance(quoted)) !==
      JSON.stringify(finance) ||

    JSON.stringify(
      quotedFinance(items.map(item => item.id))
    ) !== JSON.stringify(finance)
  ) {
    throw Error("Financial scope mismatch");
  }

  const checks = new Set(plan.checks);

  for (const item of items) {
    if (
      !Object.hasOwn(definitions, item.id) ||
      [
        ...item.dependencies,
        ...definitions[item.id].requires
      ].some(dep => !ids.has(dep))
    ) {
      throw Error(
        "Missing module or dependency " + item.id
      );
    }
  }

  const modules = items.map(item => ({
    id: item.id,
    title: item.title,
    kind: item.kind,
    dependsOn: item.dependencies,
    records: [...definitions[item.id].records]
  }));

  for (const id of ids) {
    if (
      id === engine ||
      (
        web &&
        [
          "domainRegistration",
          "subdomain",
          "extraPage"
        ].includes(id)
      ) ||
      modules.some(module => module.id === id)
    ) {
      continue;
    }

    if (!/^custom_[a-z0-9_]{1,60}$/.test(id)) {
      throw Error("Unknown quoted item");
    }

    modules.push({
      id,
      title: id,
      kind: "Custom development",
      dependsOn: [],
      records: []
    });

    checks.add("Define the custom module " + id);
  }

  const a = brief.answers;

  const screens: {
    id: string;
    title: string;
    path: string;
    role: string;
  }[] = [];

  if (web) {
    const names = websitePages(
      a.product ?? "",
      pages!
    );

    const exact = names !== null;

    if (!exact) {
      checks.add(
        "Verify proposed page names and order against the brief."
      );
    }

    for (let i = 0; i < pages!; i++) {
      screens.push({
        id: "page-" + (i + 1),

        title: exact
          ? names[i]
          : i
            ? "Page " + (i + 1)
            : "Home",

        path: i
          ? "/page-" + (i + 1)
          : "/",

        role: "visitor"
      });
    }
  } else {
    screens.push({
      id: "home",
      title: "Overview",
      path: "/",
      role: "member"
    });
  }

  const privateModules = modules.filter(
    module => financialModule(module.id)
  );

  function preview(
    module: (typeof modules)[number]
  ) {
    return (
      web &&
      websiteCapability(
        module.id,
        module.kind
      ) !== "review"
    );
  }

  for (const module of modules) {
    if (preview(module)) {
      continue;
    }

    if (module.kind === "External service") {
      checks.add(
        "Verify access and test credentials for " +
        module.title
      );
    }

    if (module.kind === "Custom development") {
      checks.add(
        "Review implementation of " + module.title
      );
    }

    if (
      web ||
      ["ai", "voice", "auth"].includes(module.id) ||
      module.kind === "External service"
    ) {
      continue;
    }

    screens.push({
      id: module.id,
      title: module.title,
      path: "/" + module.id,

      role:
        financialModule(module.id) ||
        module.id === "currency"
          ? "finance"
          : "member"
    });
  }

  if (
    web &&
    modules.some(
      module =>
        !preview(module) &&
        module.records.length &&
        !financialModule(module.id) &&
        !(
          privateModules.length &&
          module.id === "auth"
        )
    )
  ) {
    checks.add(
      "Map private workflows to approved pages without exposing customer records."
    );
  }

  return {
    schema: 1,
    version: brief.version,
    fingerprint: brief.fingerprint,
    target: targets[engine],
    engine,
    domain,
    modules,
    screens,

    navigation: screens
      .slice(1)
      .map(screen => ({
        from: screens[0].id,
        to: screen.id,
        role: screen.role,
        returnTo: screens[0].id
      })),

    permissions: {
      default: "deny",
      tenant: "project",
      requirements: a.people ?? "",

      visitor: web
        ? ["read-public-content"]
        : [],

      member: ["read-own-records"],

      finance: finance.length
        ? ["read-authorised-finance"]
        : [],

      writeAccess:
        "Requires explicit server permission"
    },

    integrations: items
      .filter(item =>
        item.kind === "External service"
      )
      .map(item => ({
        id: item.id,
        setup: item.setup,
        mode: "mock",
        liveAccess: false
      })),

    finance,

    assistant: {
      enabled: true,
      voice: true,
      microphone: "opt-in",
      textFallback: true,
      context: "current project",
      requirements: a.assistant ?? "",

      allowedActions: [
        "explain",
        "draft"
      ]
    },

    requirements: {
      accepted: brief.source.options
        .filter(
          (_, index) =>
            brief.choices[index] === "include"
        )
        .map(item => item.text),

      followups: brief.source.followups,

      product: a.product ?? "",
      workflow: a.workflow ?? "",
      industry: a.industry ?? "",
      services: a.links ?? "",
      acceptance: a.success ?? "",

      privateFinance: privateModules.map(
        module => ({
          id: module.id,
          records: module.records,

          role:
            module.id === "payroll"
              ? "payroll"
              : "finance",

          method: "GET",

          path:
            "/api/features/" + module.id,

          data: "synthetic-only"
        })
      )
    },

    advisory: {
      summary: advice.summary,
      steps: advice.steps
    },

    checks: [...checks],
    needsReview: checks.size > 0
  };
}
