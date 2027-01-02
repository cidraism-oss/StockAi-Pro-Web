export const engines = {
  website: "Website",
  apps: "App",
  software: "Software",
  business: "Business suite"
};

const industries = {
  logistics: [
    "Transport and logistics",
    /\b(trucks?|fleet|transport|logistics|freight)\b/i,
    "How should vehicles, drivers, deliveries and trip costs be tracked?"
  ],

  retail: [
    "Retail",
    /\b(shops?|retail|stores?)\b/i,
    "How do you handle stock, sales, returns and branches?"
  ],

  medical: [
    "Healthcare",
    /\b(clinics?|medical|patients?|healthcare)\b/i,
    "Which scheduling and access controls do you need? Omit patient details."
  ],

  hospitality: [
    "Hospitality",
    /\b(hotels?|lodges?|hospitality)\b/i,
    "How do guests book, pay and change reservations?"
  ],

  construction: [
    "Construction",
    /\b(construction|contractors?)\b/i,
    "How do you manage sites, materials and subcontractors?"
  ],

  accounting: [
    "Accounting",
    /\b(accounting|accountants?|bookkeeping)\b/i,
    "Which books, reporting periods and financial statements are required?"
  ],

  property: [
    "Property",
    /\b(property|tenants?|landlords?|real estate)\b/i,
    "How do you manage leases, inspections and maintenance?"
  ],

  manufacturing: [
    "Manufacturing",
    /\b(manufacturing|factory|factories)\b/i,
    "How do you track materials, production runs and quality checks?"
  ],

  waste: [
    "Waste management",
    /\b(waste|recycling|wheelie bins?)\b/i,
    "How do you allocate bins, schedule collections and handle missed stops?"
  ],

  education: [
    "Education",
    /\b(schools?|education|students?)\b/i,
    "How do you manage classes, attendance and guardian access?"
  ],

  other: [
    "Other",
    /(?!)/,
    "Name your industry and describe its special processes."
  ]
} as const;

type Sector = keyof typeof industries;

const names = Object.keys(industries) as Sector[];

export const sectors = Object.fromEntries(
  names.map(k => [
    k,
    industries[k][0]
  ])
);

const base = {
  brief:
    "Describe your business and what you want to build.",

  engine:
    "Which product should we start with?",

  sector:
    "Which industry fits best?",

  people:
    "Who will use it and what may each person see or change?",

  workflow:
    "Describe a typical job from start to finish.",

  product:
    "What should the product include?",

  industry:
    "Which industry requirements matter?",

  finance:
    "Which financial functions do you need? Enter None if unnecessary.",

  links:
    "Which outside services should connect? Enter None if unnecessary.",

  assistant:
    "What should your AI and voice assistant do? Which actions require approval?",

  success:
    "What must work before you accept a demo?"
};

const extra = {
  tax:
    "Which tax registrations, countries and filing exports apply?",

  controls:
    "How should credit limits, supplier orders and stock be controlled?",

  reports:
    "Which forecasts, supporting documents and audit trails are needed?",

  currency:
    "Which currencies and exchange rate sources are needed?",

  bank:
    "How should statements be imported and transactions reconciled?",

  pay:
    "How do salaries, commissions and payroll approvals work?",

  credit:
    "How should credit limits and overdue balances be handled?",

  purchasing:
    "Who approves supplier orders and matches invoices?",

  stock:
    "Where is inventory held and how are transfers recorded?",

  forecast:
    "Which budgets or cash flow forecasts should be produced?",

  proof:
    "Which documents and audit records must be retained?",

  tracking:
    "Which GPS provider and location update frequency should we use?",

  offline:
    "What must work offline and how should changes sync?",

  booking:
    "How should cancellations and refunds work?",

  support:
    "Who should receive support requests?",

  ownership:
    "Who signs off on changes?",

  rollout:
    "How should the first release roll out?",

  scale:
    "How many people and transactions should the system support?",

  migrate:
    "What existing data needs importing and in which formats?",

  exception:
    "What should happen if a normal workflow fails?",

  priority:
    "Which features can wait until a later release?",

  language:
    "Which languages should screens and voice support?"
};

export const fields = {
  ...base,
  ...extra
};

export type Key = keyof typeof fields;

export type Answers = Partial<
  Record<Key, string>
>;

export const pages: Key[][] = [
  [
    "brief",
    "engine",
    "sector"
  ],
  [
    "people",
    "workflow",
    "product",
    "industry"
  ],
  [
    "finance",
    "links",
    "assistant",
    "success"
  ]
];

export function limit(k: Key) {
  return k === "brief"
    ? 2000
    : Object.hasOwn(extra, k)
      ? 280
      : 900;
}

export function suggest(text: string) {
  const engine =
    /\b(erp|business suite)\b/i.test(text)
      ? "business"
      : /\b(apps?|android|ios)\b/i.test(text)
        ? "apps"
        : /\b(websites?|web sites?|landing page)\b/i.test(text)
          ? "website"
          : /\b(software|desktop)\b/i.test(text)
            ? "software"
            : "";

  const matches = names.filter(
    k => industries[k][1].test(text)
  );

  return {
    engine,
    sector:
      matches.length === 1
        ? matches[0]
        : ""
  };
}

export function prompts(
  a: Answers,
  interactive = true
) {
  const product = {
    website:
      "Which pages, branding and visitor actions should the website support?",

    apps:
      "Which devices, offline features and notifications should the app support?",

    software:
      "Which screens, reports and imports should the software support?",

    business:
      "Which departments share data and where should access be restricted?"
  }[a.engine as keyof typeof engines];

  return {
    ...fields,

    product:
      product || base.product,

    industry:
      industries[a.sector as Sector]?.[2] ||
      base.industry,

    ...(interactive && a.engine === "website"
      ? {
          product:
            "Start with a separate line such as Pages: Home, About, Contact. Then describe branding, languages, visitor actions and your domain choice.",

          workflow:
            "Describe the visitor journey. For shops include minimum quantities, delivery and returns. For bookings include availability and cancellations. For applications include document requirements.",

          people:
            "Which pages are public? Who can sign in, manage content, view records and approve changes?",

          links:
            "Which payment, email, calendar or other services should connect? Enter None if unnecessary. Never include passwords or keys."
        }
      : {})
  };
}

export function groups(
  a: Answers
): Key[][] {
  const t = pages
    .flat()
    .map(k => a[k])
    .join(" ")
    .toLowerCase();

  const list: Key[] = [];

  function ask(
    k: keyof typeof extra,
    covered: RegExp
  ) {
    if (!covered.test(t)) {
      list.push(k);
    }
  }

  if (/fleet|tracking|logistics|waste/.test(t)) {
    ask(
      "tracking",
      /no gps|no tracking|every \d+ (seconds|minutes)/
    );
  }

  if (
    a.engine === "apps" ||
    /drivers|field staff/.test(t)
  ) {
    ask(
      "offline",
      /offline|online only/
    );
  }

  if (/booking|reservation/.test(t)) {
    ask(
      "booking",
      /refund|cancellation/
    );
  }

  if (
    !/^none$/i.test(
      a.finance?.trim() ?? ""
    ) &&
    /accounting|bookkeeping|invoic|payroll|ledger|commission/.test(t)
  ) {
    if (/payroll|commission/.test(t)) {
      ask(
        "pay",
        /\d+% commission|payroll approved by/
      );
    }

    ask(
      "tax",
      /vat registered|not registered for vat|no vat|tax exempt/
    );

    ask(
      "currency",
      /zar only|single currency|multi.currency|rand only/
    );

    ask(
      "bank",
      /bank reconcil|no bank import/
    );

    if (a.sector === "accounting") {
      ask(
        "controls",
        /credit limit.*purchase order.*stock/
      );

      ask(
        "reports",
        /forecast.*audit trail/
      );
    }

    if (a.sector !== "accounting") {
      ask(
        "credit",
        /credit limit|cash only/
      );

      ask(
        "purchasing",
        /purchase order|no suppliers/
      );

      ask(
        "forecast",
        /cash flow forecast|no forecast/
      );

      ask(
        "proof",
        /audit trail|document retention/
      );
    }
  }

  if (
    a.sector !== "accounting" &&
    /retail|stock|inventory|manufacturing/.test(t)
  ) {
    ask(
      "stock",
      /stock transfer|no inventory/
    );
  }

  ask(
    "scale",
    /\d+ (users|transactions|employees)/
  );

  ask(
    "migrate",
    /no migration|no import|import.*(pdf|csv|excel)/
  );

  ask(
    "exception",
    /on failure|if .*fails/
  );

  ask(
    "priority",
    /phase two|later release/
  );

  ask(
    "language",
    /english only|languages? required/
  );

  if (list.length < 3) {
    for (
      const k of [
        "support",
        "ownership",
        "rollout"
      ] as const
    ) {
      if (!list.includes(k)) {
        list.push(k);
      }
    }
  }

  return [
    ...pages,
    list.slice(0, 5)
  ];
}

export function validate(
  raw: unknown
): Answers {
  if (
    !raw ||
    typeof raw !== "object" ||
    Array.isArray(raw)
  ) {
    throw Error();
  }

  const a: Answers = {};

  for (
    const [name, value] of Object.entries(raw)
  ) {
    const k = name as Key;

    if (
      !Object.hasOwn(fields, k) ||
      typeof value !== "string" ||
      value.length > limit(k)
    ) {
      throw Error();
    }

    if (
      value &&
      (
        (
          k === "engine" &&
          !Object.hasOwn(engines, value)
        ) ||
        (
          k === "sector" &&
          !Object.hasOwn(sectors, value)
        )
      )
    ) {
      throw Error();
    }

    a[k] = value.trim();
  }

  return a;
}

export function review(
  input: Answers
) {
  const a = validate(input);

  const q = prompts(a, false);

  const text = groups(a)
    .flat()
    .map(
      k =>
        q[k] +
        "\n" +
        (a[k] || "—")
    )
    .join("\n\n");

  if (text.length > 12000) {
    throw Error("Brief too long");
  }

  return text;
}
