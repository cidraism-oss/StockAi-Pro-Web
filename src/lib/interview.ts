export const engines = {
  website: "Website",

  apps: "App",

  software: "Software",

  business: "Business suite"
};

export const sectors = {
  logistics:
    "Transport and logistics",

  retail:
    "Retail",

  medical:
    "Healthcare",

  hospitality:
    "Hospitality",

  construction:
    "Construction",

  other:
    "Other"
};

export const fields = {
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
    "Which financial functions do you need?",

  links:
    "Which outside services should connect?",

  assistant:
    "What should your AI and voice assistant do? Which actions require approval?",

  success:
    "What must work before you accept a demo?"
};

export type Key =
  keyof typeof fields;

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

export function suggest(
  text: string
) {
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

  const sector =
    /\b(trucks?|fleet|transport|logistics|freight)\b/i.test(text)
      ? "logistics"

      : /\b(shops?|retail|stores?)\b/i.test(text)
        ? "retail"

        : /\b(clinics?|medical|patients?|healthcare)\b/i.test(text)
          ? "medical"

          : /\b(hotels?|lodges?|hospitality)\b/i.test(text)
            ? "hospitality"

            : /\b(construction|contractors?)\b/i.test(text)
              ? "construction"

              : "";

  return {
    engine,
    sector
  };
}

export function prompts(
  a: Answers
) {
  const product = {
    website:
      "Which pages, branding and visitor actions should the website support?",

    apps:
      "Which devices, offline features and notifications should the app support?",

    software:
      "Which screens, reports and imports should the software support?",

    business:
      "Which departments must share data and where should access be restricted?"

  }[
    a.engine as keyof typeof engines
  ];

  const industry = {
    logistics:
      "How should we track vehicles, drivers, deliveries and costs per trip?",

    retail:
      "How do you manage stock, sales, returns and branches?",

    medical:
      "Which scheduling and access controls do you need? Omit patient details.",

    hospitality:
      "How do guests book, pay and change reservations?",

    construction:
      "How do you manage sites, materials and subcontractors?",

    other:
      "Name your industry and describe any special rules or processes."

  }[
    a.sector as keyof typeof sectors
  ];

  const text = [
    a.brief,

    a.workflow,

    a.product,

    a.industry
  ].join(" ");

  return {
    ...fields,

    product:
      product || fields.product,

    industry:
      industry || fields.industry,

    finance:
      /invoic|profit|payroll|accounting|costs?/i.test(text)

        ? "Which invoices, cost reports, payroll or accounting features are essential?"

        : "Do you need financial features? Describe them or enter None.",

    links:
      /tracking|gps|fleet/i.test(text)

        ? "Which tracking provider, maps or other services should connect? Enter None if unnecessary."

        : "Which payment, email or other services should connect? Enter None if unnecessary."
  };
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
    const [
      name,
      value
    ] of Object.entries(raw)
  ) {
    if (
      !Object.hasOwn(
        fields,
        name
      ) ||

      typeof value !== "string" ||

      value.length >
        (
          name === "brief"
            ? 2000
            : 900
        )
    ) {
      throw Error();
    }

    if (
      value &&

      (
        (
          name === "engine" &&

          !Object.hasOwn(
            engines,
            value
          )
        ) ||

        (
          name === "sector" &&

          !Object.hasOwn(
            sectors,
            value
          )
        )
      )
    ) {
      throw Error();
    }

    a[name as Key] = value.trim();
  }

  return a;
}

export function review(
  input: Answers
) {
  const a = validate(input);

  const questions = prompts(a);

  return pages
    .flat()
    .map(
      k =>
        questions[k] +
        "\n" +
        (a[k] || "—")
    )
    .join("\n\n");
}
