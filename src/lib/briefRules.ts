import {
  features,
  type Feature
} from "./projectFinance";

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

function finance(
  key: Feature,
  pattern: RegExp,
  setup: string
): Rule {
  return [
    features[key],
    key === "payroll" ? custom : core,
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

export const rules: Record<string, Rule> = {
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
    /log[ -]?in|sign[ -]?in|user accounts?|customer accounts?|customer portal|authentication|permissions/,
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
    /online payments?|payment gateway|paystack|stripe|paypal|card payments?|checkout/,
    "Confirm merchant account, server keys and webhook signing",
    "Transaction fees"
  ],

  shop: [
    "Online shop",
    custom,
    /e-?commerce|online (shop|store)|shopping cart|minimum order quantit(?:y|ies)|\bmoq\b/,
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
    "WhatsApp or SMS messaging",
    external,
    /whats\s?app|\bsms\b/,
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

export function displayOnlyEmail(part: string) {
  return /^(?:please\s+)?(?:show|display|list|publish)\s+(?:(?:our|my|the|a)\s+)?(?:(?:business|company|contact|support)\s+)?e-?mail(?:\s+address)?(?:\s+(?:on|in)\s+(?:the\s+)?(?:contact page|home page|homepage|footer|header|website|site))?$/.test(
    part.trim()
  );
}
