import {
  featurePlan,
  quotedFinance
} from "./featurePlan";

import {
  financialModule,
  modules as definitions
} from "./databaseSchema";

type Input = {
  brief:
    Parameters<typeof featurePlan>[0];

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

  const {
    engine,
    items
  } = plan;

  const web = engine === "website";

  const ids = new Set(quoted);

  if (
    !Object.hasOwn(targets, engine) ||

    !ids.has(engine) ||

    ids.size !== quoted.length ||

    !ids.has("ai") ||

    !ids.has("voice") ||

    ids.has("domain") ||

    items.some(
      item => !ids.has(item.id)
    ) ||

    brief.status !==
      "Customer confirmed" ||

    brief.pending.length ||

    !advice.steps.length ||

    advice.questions.length
  ) {
    throw Error(
      "Unconfirmed design inputs"
    );
  }

  if (
    web &&
    (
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

      ids.has("extraPage") !==
        (pages > 4)
    )
  ) {
    throw Error(
      "Check website scope"
    );
  }

  if (
    JSON.stringify(
      quotedFinance(quoted)
    ) !== JSON.stringify(finance) ||

    JSON.stringify(
      quotedFinance(
        items.map(i => i.id)
      )
    ) !== JSON.stringify(finance)
  ) {
    throw Error(
      "Financial scope mismatch"
    );
  }

  const checks = new Set(
    plan.checks
  );

  const modules = items.map(
    item => ({
      id: item.id,

      title: item.title,

      kind: item.kind,

      dependsOn: item.dependencies,

      records: [
        ...definitions[item.id].records
      ]
    })
  );

  for (const id of ids) {
    if (
      id === engine ||

      (
        web &&

        [
          "subdomain",
          "extraPage"
        ].includes(id)
      ) ||

      modules.some(
        m => m.id === id
      )
    ) {
      continue;
    }

    if (
      !/^custom_[a-z0-9_]{1,60}$/.test(id)
    ) {
      throw Error(
        "Unknown quoted item"
      );
    }

    modules.push({
      id,

      title: id,

      kind: "Custom development",

      dependsOn: [],

      records: []
    });

    checks.add(
      "Define the custom module " + id
    );
  }

  const a = brief.answers;

  const screens: {
    id: string;
    title: string;
    path: string;
    role: string;
  }[] = [];

  if (web) {
    const specified = (
      a.product ?? ""
    ).match(
      /(?:^|\n)pages?\s*:\s*([^\n]+)/i
    );

    const names =
      specified?.[1]
        .split(/[,;]/)
        .map(x => x.trim())
        .filter(Boolean) ?? [];

    const exact =
      names.length === pages &&

      new Set(names).size ===
        names.length &&

      names.every(
        name => name.length <= 240
      );

    if (!exact) {
      checks.add(
        "Verify proposed page names and order against the brief."
      );
    }

    for (
      let i = 0;
      i < pages!;
      i++
    ) {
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

  const privateModules =
    modules.filter(
      m => financialModule(m.id)
    );

  for (const m of modules) {
    if (
      m.kind === "External service"
    ) {
      checks.add(
        "Verify access and test credentials for " +
        m.title
      );
    }

    if (
      m.kind === "Custom development"
    ) {
      checks.add(
        "Review implementation of " +
        m.title
      );
    }

    if (
      web ||

      [
        "ai",
        "voice",
        "auth"
      ].includes(m.id) ||

      m.kind === "External service"
    ) {
      continue;
    }

    screens.push({
      id: m.id,

      title: m.title,

      path: "/" + m.id,

      role:
        financialModule(m.id) ||
        m.id === "currency"

          ? "finance"

          : "member"
    });
  }

  if (
    web &&
    modules.some(
      m =>
        m.records.length &&

        !financialModule(m.id) &&

        !(
          privateModules.length &&
          m.id === "auth"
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
      .map(s => ({
        from: screens[0].id,

        to: s.id,

        role: s.role,

        returnTo: screens[0].id
      })),

    permissions: {
      default: "deny",

      tenant: "project",

      requirements: a.people ?? "",

      visitor: web
        ? ["read-public-content"]
        : [],

      member: [
        "read-own-records"
      ],

      finance: finance.length
        ? ["read-authorised-finance"]
        : [],

      writeAccess:
        "Requires explicit server permission"
    },

    integrations: items
      .filter(
        i => i.kind === "External service"
      )
      .map(i => ({
        id: i.id,

        setup: i.setup,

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
          (_, i) =>
            brief.choices[i] === "include"
        )
        .map(x => x.text),

      followups:
        brief.source.followups,

      product: a.product ?? "",

      workflow: a.workflow ?? "",

      industry: a.industry ?? "",

      services: a.links ?? "",

      acceptance: a.success ?? "",

      privateFinance:
        privateModules.map(
          m => ({
            id: m.id,

            records: m.records,

            role:
              m.id === "payroll"
                ? "payroll"
                : "finance",

            method: "GET",

            path:
              "/api/features/" + m.id,

            data: "synthetic-only"
          })
        )
    },

    advisory: {
      summary: advice.summary,

      steps: advice.steps
    },

    checks: [...checks],

    needsReview:
      checks.size > 0
  };
}
