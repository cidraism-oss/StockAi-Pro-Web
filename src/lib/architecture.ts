import {
  featurePlan
} from "./featurePlan";

type Brief = Parameters<
  typeof featurePlan
>[0];

type Input = {
  brief: Brief;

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

const targets: Record<
  string,
  string
> = {
  website:
    "Responsive website",

  apps:
    "Mobile app",

  software:
    "Desktop application",

  business:
    "Business workspace"
};

const collections: Record<
  string,
  string[]
> = {
  auth: [
    "members"
  ],

  files: [
    "fileMetadata"
  ],

  documents: [
    "extractions"
  ],

  ledger: [
    "accounts",

    "journals"
  ],

  payroll: [
    "employees",

    "payRuns"
  ],

  payments: [
    "transactions"
  ],

  shop: [
    "catalogue",

    "orders"
  ],

  email: [
    "outbox"
  ],

  messaging: [
    "messages"
  ],

  tracking: [
    "vehicles",

    "positions"
  ],

  booking: [
    "reservations"
  ],

  currency: [
    "exchangeRates"
  ],

  stock: [
    "stockMovements"
  ]
};

export function architecture({
  brief,

  quoted,

  pages,

  domain,

  finance,

  advice
}: Input) {
  const plan = featurePlan(
    brief
  );

  const {
    engine,
    items
  } = plan;

  const web =
    engine === "website";

  const ids =
    new Set(quoted);

  if (
    !Object.hasOwn(
      targets,
      engine
    ) ||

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
      ].includes(
        domain ?? ""
      ) ||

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

  const checks =
    new Set<string>();

  const modules = items.map(
    item => ({
      id: item.id,

      title: item.title,

      kind: item.kind,

      dependsOn:
        item.dependencies,

      records:
        collections[item.id] ?? []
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
      !/^custom_[a-z0-9_]{1,60}$/.test(
        id
      )
    ) {
      throw Error(
        "Unknown quoted item"
      );
    }

    modules.push({
      id,

      title: id,

      kind:
        "Custom development",

      dependsOn: [],

      records: []
    });

    checks.add(
      "Define the custom module " +
      id
    );
  }

  if (
    ids.has("ledger") !==
      finance.includes("ledger") ||

    ids.has("payroll") !==
      finance.includes("payroll") ||

    ids.has("stock") !==
      finance.includes("inventory")
  ) {
    throw Error(
      "Financial scope mismatch"
    );
  }

  const screens: {
    id: string;

    title: string;

    path: string;

    role: string;
  }[] = [];

  if (web) {
    const specified = (
      brief.answers.product ?? ""
    ).match(
      /(?:^|\n)pages?\s*:\s*([^\n]+)/i
    );

    const names =
      specified?.[1]
        .split(/[,;]/)
        .map(
          x => x.trim()
        )
        .filter(Boolean) ?? [];

    const exact =
      names.length === pages &&

      new Set(names).size ===
        names.length;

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
        id:
          "page-" + (i + 1),

        title:
          exact

            ? names[i]

            : i === 0

              ? "Home"

              : "Page " + (i + 1),

        path:
          i === 0

            ? "/"

            : "/page-" + (i + 1),

        role:
          "visitor"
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

      path:
        "/" + m.id,

      role:
        [
          "ledger",

          "payroll",

          "stock",

          "currency"
        ].includes(m.id)

          ? "finance"

          : "member"
    });
  }

  if (
    web &&

    modules.some(
      m => m.records.length
    )
  ) {
    checks.add(
      "Map private workflows to approved pages without exposing customer records."
    );
  }

  const a = brief.answers;

  return {
    schema: 1,

    version:
      brief.version,

    fingerprint:
      brief.fingerprint,

    target:
      targets[engine],

    engine,

    domain,

    modules,

    screens,

    navigation:
      screens
        .slice(1)
        .map(
          s => ({
            from:
              screens[0].id,

            to:
              s.id,

            role:
              s.role,

            returnTo:
              screens[0].id
          })
        ),

    permissions: {
      default: "deny",

      tenant: "project",

      requirements:
        a.people ?? "",

      visitor:
        web

          ? [
              "read-public-content"
            ]

          : [],

      member: [
        "read-own-records"
      ],

      finance:
        finance.length

          ? [
              "read-authorised-finance"
            ]

          : [],

      writeAccess:
        "Requires explicit server permission"
    },

    integrations:
      items
        .filter(
          i =>
            i.kind ===
              "External service"
        )
        .map(
          i => ({
            id: i.id,

            setup: i.setup,

            mode: "mock",

            liveAccess: false
          })
        ),

    finance,

    assistant: {
      enabled: true,

      voice: true,

      microphone:
        "opt-in",

      textFallback: true,

      context:
        "current project",

      requirements:
        a.assistant ?? "",

      allowedActions: [
        "explain",

        "draft"
      ]
    },

    requirements: {
      accepted:
        brief.source.options
          .filter(
            (_, i) =>
              brief.choices[i] ===
                "include"
          )
          .map(
            x => x.text
          ),

      followups:
        brief.source.followups,

      product:
        a.product ?? "",

      workflow:
        a.workflow ?? "",

      industry:
        a.industry ?? "",

      services:
        a.links ?? "",

      acceptance:
        a.success ?? ""
    },

    advisory: {
      summary:
        advice.summary,

      steps:
        advice.steps
    },

    checks: [
      ...checks
    ],

    needsReview:
      checks.size > 0
  };
}
