export const features = {
  ledger: "General ledger",

  reports: "Management reports",

  invoices:
    "Invoices and customer balances",

  suppliers:
    "Suppliers and expenses",

  costing:
    "Job and product costing",

  payroll:
    "Payroll and commissions",

  bank:
    "Bank reconciliation",

  tax:
    "Tax preparation",

  inventory:
    "Stock valuation"
};

export type Feature =
  keyof typeof features;

export const options =
  Object.keys(features) as Feature[];

export function suggest(
  brief: string
) {
  const rules: Record<
    Feature,
    RegExp
  > = {
    ledger:
      /accounting|bookkeep|ledger|finance/i,

    reports:
      /profit|financial report|management report|cash flow/i,

    invoices:
      /invoic|billing|receivabl|medical|clinic|store|e-commerce/i,

    suppliers:
      /supplier|payable|expense|construction|manufactur/i,

    costing:
      /costing|construction|manufactur|logistic|fleet|margin/i,

    payroll:
      /salary|salaries|payroll|commission|payslip|wage/i,

    bank:
      /bank statement|reconcil/i,

    tax:
      /\b(vat|tax|sars|paye|uif)\b/i,

    inventory:
      /inventory|stock control|warehouse|manufactur|online store/i
  };

  return options.filter(
    k => rules[k].test(brief)
  );
}

export function normalise(
  input: unknown
): Feature[] {
  if (
    !Array.isArray(input) ||
    input.length > options.length ||
    input.some(
      x => !options.includes(x)
    )
  ) {
    throw Error("Invalid features");
  }

  return options.filter(
    k =>
      input.includes(k) ||
      (
        k === "ledger" &&
        input.length > 0
      )
  );
}

export function safeId(
  v: unknown
): v is string {
  return (
    typeof v === "string" &&
    /^[a-zA-Z0-9_-]{1,128}$/.test(v) &&
    !/^__.*__$/.test(v)
  );
}

export function environment(
  mode: unknown,
  status: unknown
) {
  if (
    mode === "test" ||
    status === "test_purchase"
  ) {
    return "test";
  }

  return mode === "live"
    ? "live"
    : "unconfirmed";
}
