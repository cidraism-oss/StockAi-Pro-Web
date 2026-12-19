import {
  features,
  normalise,
  options,
  type Feature
} from "./projectFinance";

type Brief = {
  version: number;
  fingerprint: string;
  status: string;
  pending: string[];

  answers: Record<string, string>;

  choices: string[];

  source: {
    options: {
      category: string;
      text: string;
    }[];

    followups: {
      question: string;
      answer: string;
    }[];
  };
};

type Kind =
  | "CORE module"
  | "External service"
  | "Custom development";

type Rule = [
  string,
  Kind,
  RegExp,
  string,
  string,
  string[]?
];

const core = "CORE module";

const external = "External service";

const custom = "Custom development";

export const financeId = (
  key: Feature
) =>
  key === "inventory"
    ? "stock"
    : key;

export const financeIds =
  options.map(financeId);

export function quotedFinance(
  ids: string[]
) {
  const set = new Set(ids);

  const selected = normalise(
    options.filter(
      key => set.has(financeId(key))
    )
  );

  if (
    set.size !== ids.length ||

    (
      selected.length &&

      (
        !set.has("ledger") ||
        !set.has("auth")
      )
    )
  ) {
    throw Error(
      "Check duplicate items, ledger and user access."
    );
  }

  return selected;
}

function finance(
  key: Feature,
  pattern: RegExp,
  setup: string
): Rule {
  return [
    features[key],

    key === "payroll"
      ? custom
      : core,

    pattern,

    setup,

    "Finance module and storage",

    [
      key === "ledger"
        ? "auth"
        : "ledger"
    ]
  ];
}

const rules: Record<string, Rule> = {
  ai: [
    "AI assistant",

    core,

    /\bai\b/,

    "Model provider account and server key",

    "Token usage"
  ],

  voice: [
    "Voice interaction",

    core,

    /\bvoice\b/,

    "Microphone consent and browser support",

    "Check premium speech usage",

    ["ai"]
  ],

  auth: [
    "User access",

    core,

    /log[ -]?in|sign[ -]?in|user accounts?|authentication|permissions/,

    "Firebase project and role mapping",

    "Authentication usage"
  ],

  files: [
    "Document storage",

    external,

    /file storage|document storage|uploads?|store documents/,

    "Private storage bucket and retention rules",

    "Storage and transfer"
  ],

  documents: [
    "PDF processing",

    custom,

    /\bpdfs?\b|\bocr\b|document extraction/,

    "Check sample layouts and OCR provider access",

    "Per page if OCR is needed",

    ["files", "auth"]
  ],

  ledger: finance(
    "ledger",

    /accounting|book[ -]?keeping|ledger|journal entries/,

    "FinanceAI book and account mapping"
  ),

  reports: finance(
    "reports",

    /(?:financial|management|profitability|profit|vat) report|cash[ -]?flow|balance sheets?|income statements?|profit and loss|financial statements?/,

    "Confirm reporting periods and account mappings"
  ),

  invoices: finance(
    "invoices",

    /invoic|credit notes?|accounts? receivable|customer balances?|customer billing/,

    "Confirm customer accounts and invoice numbering"
  ),

  suppliers: finance(
    "suppliers",

    /(?:supplier|vendor)\s+(?:bills?|invoices?|payments?|accounts?)|accounts? payable|\bexpenses?\b|expense (?:claims?|tracking)/,

    "Confirm supplier accounts and expense approvals"
  ),

  costing: finance(
    "costing",

    /\bcosting\b|(?:job|product|manufacturing|production|unit|project) costs?\b|cost of goods/,

    "Confirm cost inputs and allocation rules"
  ),

  payroll: finance(
    "payroll",

    /payroll|pay[ -]?slips?|\b(?:paye|uif|wages?|salaries|salary)\b|(?:sales|rep|staff) commissions?/,

    "Check jurisdiction, payroll permissions and rules"
  ),

  bank: finance(
    "bank",

    /bank (?:statements?|reconcil|feeds?)|reconcile (?:the |my |our )?bank/,

    "Confirm statement formats and matching rules"
  ),

  tax: finance(
    "tax",

    /\b(?:vat|tax|sars|paye|uif)\b/,

    "Confirm jurisdiction, tax periods and review permissions"
  ),

  stock: finance(
    "inventory",

    /inventory|stock (?:control|management|valuation|levels?|movements?)|warehouse/,

    "Confirm stock locations and valuation rules"
  ),

  payments: [
    "Online payments",

    external,

    /online payments?|payment gateway|paystack|stripe|card payments?|checkout/,

    "Confirm merchant account, server keys and webhook signing",

    "Transaction fees"
  ],

  shop: [
    "Online shop",

    custom,

    /e-?commerce|online (shop|store)|shopping cart/,

    "Catalogue, stock, delivery and checkout design",

    "Hosting and order volume"
  ],

  email: [
    "Email delivery",

    external,

    /\be-?mails?\b|resend|smtp/,

    "Sending account, verified domain and API key",

    "Message volume"
  ],

  messaging: [
    "WhatsApp messaging",

    external,

    /whats\s?app/,

    "Business sender, templates and access token",

    "Message fees"
  ],

  maps: [
    "Mapping",

    external,

    /maps? api|google maps|route planning|mapping/,

    "Maps account and restricted API key",

    "Map and routing requests"
  ],

  tracking: [
    "Vehicle tracking",

    external,

    /\bgps\b|vehicle tracking|fleet tracking|telematics/,

    "Telematics vendor, device access and API documentation",

    "Device subscriptions and requests",

    ["maps", "auth"]
  ],

  booking: [
    "Bookings",

    custom,

    /bookings?|appointments?|reservations?/,

    "Availability rules and calendar access if connected",

    "Check calendar service fees"
  ],

  currency: [
    "Currency management",

    custom,

    /multi[- ]?currency|exchange rates?|international transactions/,

    "Currency policy and rates source",

    "Rate feed if required",

    ["ledger"]
  ],

  domain: [
    "New domain enquiry",

    external,

    /new domain|domain registration|register a domain/,

    "Checkout disabled until renewal terms are settled",

    "Annual renewal unresolved"
  ]
};

export function featurePlan(
  b: Brief
) {
  const found =
    new Map<string, Set<string>>();

  const checks =
    new Set(b.pending);

  const reviewLinks =
    new Set<string>();

  function add(
    id: string,
    reason: string
  ) {
    const existing = found.get(id);

    if (existing) {
      existing.add(reason);

      return;
    }

    found.set(
      id,
      new Set([reason])
    );

    for (
      const dep of rules[id][5] ?? []
    ) {
      add(
        dep,

        "Dependency of " +
        rules[id][0]
      );
    }
  }

  add(
    "ai",
    "Platform requirement"
  );

  add(
    "voice",
    "Platform requirement"
  );

  function scan(
    raw: string,

    source: string,

    integration = false
  ) {
    const text = raw
      .trim()
      .toLowerCase();

    if (
      !text ||

      /^(none|no|n\/a|not required|not applicable)[.!]?$/.test(
        text
      )
    ) {
      return;
    }

    if (integration) {
      reviewLinks.add(raw);
    }

    for (
      const part of text.split(
        /[.;\n]+/
      )
    ) {
      if (
        /\b(no|not|without|exclude|except|never|avoid|optional|unsure|later|don['’]t|doesn['’]t)\b/.test(
          part
        )
      ) {
        checks.add(
          "Check exclusions or conditions in " +

          source +

          ": " +

          part.trim()
        );

        continue;
      }

      for (
        const [id, rule] of
        Object.entries(rules)
      ) {
        const input =
          id === "invoices"

            ? part.replace(
                /\b(?:supplier|vendor)\s+invoices?\b/g,
                ""
              )

            : part;

        if (rule[2].test(input)) {
          add(id, source);
        }
      }
    }
  }

  for (
    const [key, value] of
    Object.entries(b.answers)
  ) {
    if (
      key !== "sector" &&
      key !== "engine"
    ) {
      scan(
        value,

        key,

        key === "links" ||
        key === "tracking"
      );
    }
  }

  b.source.options.forEach(
    (item, i) => {
      if (
        b.choices[i] === "include"
      ) {
        scan(
          item.text,

          "Accepted suggestion " +
            (i + 1),

          item.category ===
            "integrations"
        );
      }
    }
  );

  b.source.followups.forEach(
    (item, i) => {
      const answer =
        item.answer.trim();

      if (
        /^(yes|needed|required)[.!]?$/i.test(
          answer
        )
      ) {
        checks.add(
          "Clarify follow-up " +

          (i + 1) +

          ": " +

          item.question
        );
      } else {
        scan(
          answer,

          "Follow-up " +
            (i + 1)
        );
      }
    }
  );

  if (found.has("domain")) {
    checks.add(
      "New-domain checkout remains disabled."
    );
  }

  if (
    b.status !== "Customer confirmed"
  ) {
    checks.add(
      "Resolve the outstanding brief decisions."
    );
  }

  if (reviewLinks.size) {
    checks.add(
      "Verify the listed integrations and provider terms."
    );
  }

  const items = Array.from(
    found,

    ([id, reasons]) => {
      const [
        title,

        kind,

        ,

        setup,

        recurring,

        dependencies = []
      ] = rules[id];

      return {
        id,

        title,

        kind,

        setup,

        recurring,

        dependencies,

        reasons: [...reasons],

        onceOffCents: null,

        monthlyCents: null,

        verified: false
      };
    }
  );

  return {
    version: b.version,

    fingerprint: b.fingerprint,

    engine: b.answers.engine,

    items,

    checks: [...checks],

    reviewLinks: [...reviewLinks],

    domainCheckout: false,

    readyToQuote: false
  };
}
