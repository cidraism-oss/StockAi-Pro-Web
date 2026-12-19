import {
  financeIds
} from "./featurePlan";

export const financialModule = (
  id: string
) => financeIds.some(
  key => key === id
);

type Role =
  | "identity"
  | "files"
  | "finance"
  | "payroll"
  | "commerce"
  | "communications"
  | "operations"
  | "assistant"
  | "audit";

function record(
  service: Role,
  fields: Record<string, string>,
  filter: string,
  appendOnly = false
) {
  return {
    service,
    appendOnly,

    fields: {
      ...fields,
      createdAt: "serverTimestamp"
    },

    index: {
      equality: filter,
      descending: "createdAt"
    }
  };
}

const money = {
  amountMinor: "uint",
  currency: "currency"
};

const posted = {
  journalId: "ref:journals",
  sourceKey: "text"
};

const period = {
  startsAt: "timestamp",
  endsAt: "timestamp",
  currency: "currency"
};

const bill = {
  ...posted,

  number: "text",
  issuedAt: "timestamp",
  dueAt: "timestamp",
  subtotalMinor: "uint",
  taxMinor: "uint",
  totalMinor: "uint",
  currency: "currency"
};

export const schema = {
  auditEvents: record(
    "audit",
    {
      actor: "principal",
      action: "text",
      target: "localPath"
    },
    "actor",
    true
  ),

  assistantMemory: record(
    "assistant",
    {
      subject: "principal",
      summary: "text",
      expiresAt: "timestamp"
    },
    "subject"
  ),

  members: record(
    "identity",
    {
      subject: "principal",
      role: "text",
      active: "boolean"
    },
    "subject"
  ),

  fileMetadata: record(
    "files",
    {
      uploader: "principal",
      objectKey: "localPath",
      mime: "text"
    },
    "uploader"
  ),

  extractions: record(
    "files",
    {
      fileId: "ref:fileMetadata",
      result: "text"
    },
    "fileId",
    true
  ),

  accounts: record(
    "finance",
    {
      code: "text",
      name: "text",
      currency: "currency"
    },
    "code"
  ),

  journals: record(
    "finance",
    {
      sourceKey: "text",
      currency: "currency",
      postedAt: "timestamp",
      lines: "journalLines",
      reversalOf: "optionalRef:journals"
    },
    "sourceKey",
    true
  ),

  reportRuns: record(
    "finance",
    {
      ...period,
      kind: "text",
      requestedBy: "principal",
      cutoff: "timestamp"
    },
    "kind",
    true
  ),

  reportLines: record(
    "finance",
    {
      reportId: "ref:reportRuns",
      accountId: "ref:accounts",
      debitMinor: "uint",
      creditMinor: "uint"
    },
    "reportId",
    true
  ),

  customers: record(
    "finance",
    {
      code: "text",
      name: "text"
    },
    "code"
  ),

  invoices: record(
    "finance",
    {
      ...bill,
      customerId: "ref:customers"
    },
    "customerId",
    true
  ),

  receipts: record(
    "finance",
    {
      ...money,
      ...posted,
      invoiceId: "ref:invoices"
    },
    "invoiceId",
    true
  ),

  suppliers: record(
    "finance",
    {
      code: "text",
      name: "text"
    },
    "code"
  ),

  expenses: record(
    "finance",
    {
      ...bill,
      supplierId: "ref:suppliers",
      accountId: "ref:accounts"
    },
    "supplierId",
    true
  ),

  disbursements: record(
    "finance",
    {
      ...money,
      ...posted,
      expenseId: "ref:expenses"
    },
    "expenseId",
    true
  ),

  costRuns: record(
    "finance",
    {
      itemKey: "text",
      units: "positiveInt",
      currency: "currency"
    },
    "itemKey",
    true
  ),

  costInputs: record(
    "finance",
    {
      runId: "ref:costRuns",
      category: "text",
      quantity: "positiveInt",
      unitMinor: "uint"
    },
    "runId",
    true
  ),

  employees: record(
    "payroll",
    {
      employeeNumber: "text",
      name: "text"
    },
    "employeeNumber"
  ),

  payRuns: record(
    "payroll",
    {
      employeeId: "ref:employees",
      journalId: "ref:journals",
      period: "text",
      grossMinor: "uint",
      netMinor: "uint",
      currency: "currency"
    },
    "employeeId",
    true
  ),

  bankLines: record(
    "finance",
    {
      ...money,
      accountId: "ref:accounts",
      externalKey: "text",
      direction: "text",
      bookedAt: "timestamp"
    },
    "accountId",
    true
  ),

  bankMatches: record(
    "finance",
    {
      lineId: "ref:bankLines",
      journalId: "ref:journals",

      ...money,

      matchedBy: "principal"
    },
    "lineId",
    true
  ),

  taxDrafts: record(
    "finance",
    {
      ...period,
      jurisdiction: "text",
      taxType: "text",
      ruleVersion: "text",
      preparedBy: "principal"
    },
    "taxType",
    true
  ),

  taxLines: record(
    "finance",
    {
      draftId: "ref:taxDrafts",
      journalId: "ref:journals",
      category: "text",
      baseMinor: "uint",
      taxMinor: "uint"
    },
    "draftId",
    true
  ),

  stockMovements: record(
    "operations",
    {
      sku: "text",
      delta: "nonzeroInt",
      sourceKey: "text",
      unitCostMinor: "uint",
      currency: "currency",
      location: "text"
    },
    "sku",
    true
  ),

  transactions: record(
    "finance",
    {
      providerReference: "text",
      ...money
    },
    "providerReference",
    true
  ),

  catalogue: record(
    "commerce",
    {
      sku: "text",
      name: "text",
      priceMinor: "uint",
      currency: "currency"
    },
    "sku"
  ),

  orders: record(
    "commerce",
    {
      customerKey: "text",
      totalMinor: "uint",
      currency: "currency"
    },
    "customerKey"
  ),

  orderItems: record(
    "commerce",
    {
      orderId: "ref:orders",
      productId: "ref:catalogue",
      quantity: "positiveInt",
      unitMinor: "uint"
    },
    "orderId"
  ),

  outbox: record(
    "communications",
    {
      recipient: "text",
      template: "text",
      status: "text"
    },
    "status"
  ),

  messages: record(
    "communications",
    {
      thread: "text",
      sender: "principal",
      body: "text"
    },
    "thread"
  ),

  vehicles: record(
    "operations",
    {
      registration: "text"
    },
    "registration"
  ),

  positions: record(
    "operations",
    {
      vehicleId: "ref:vehicles",
      location: "geoPoint",
      observedAt: "timestamp"
    },
    "vehicleId",
    true
  ),

  reservations: record(
    "operations",
    {
      resource: "text",
      startsAt: "timestamp",
      endsAt: "timestamp"
    },
    "resource"
  ),

  exchangeRates: record(
    "finance",
    {
      base: "currency",
      quote: "currency",
      rate: "positiveDecimal"
    },
    "base",
    true
  )
};

type Definition = {
  requires: string[];

  records: (keyof typeof schema)[];
};

export const modules:
  Record<string, Definition> = {
  ai: {
    requires: [],
    records: []
  },

  voice: {
    requires: ["ai"],
    records: []
  },

  auth: {
    requires: [],
    records: ["members"]
  },

  files: {
    requires: [],
    records: ["fileMetadata"]
  },

  documents: {
    requires: ["files", "auth"],
    records: ["extractions"]
  },

  ledger: {
    requires: ["auth"],
    records: [
      "accounts",
      "journals"
    ]
  },

  reports: {
    requires: ["ledger"],
    records: [
      "reportRuns",
      "reportLines"
    ]
  },

  invoices: {
    requires: ["ledger"],
    records: [
      "customers",
      "invoices",
      "receipts"
    ]
  },

  suppliers: {
    requires: ["ledger"],
    records: [
      "suppliers",
      "expenses",
      "disbursements"
    ]
  },

  costing: {
    requires: ["ledger"],
    records: [
      "costRuns",
      "costInputs"
    ]
  },

  payroll: {
    requires: ["ledger"],
    records: [
      "employees",
      "payRuns"
    ]
  },

  bank: {
    requires: ["ledger"],
    records: [
      "bankLines",
      "bankMatches"
    ]
  },

  tax: {
    requires: ["ledger"],
    records: [
      "taxDrafts",
      "taxLines"
    ]
  },

  stock: {
    requires: ["ledger"],
    records: ["stockMovements"]
  },

  payments: {
    requires: [],
    records: ["transactions"]
  },

  shop: {
    requires: [],
    records: [
      "catalogue",
      "orders",
      "orderItems"
    ]
  },

  email: {
    requires: [],
    records: ["outbox"]
  },

  messaging: {
    requires: [],
    records: ["messages"]
  },

  maps: {
    requires: [],
    records: []
  },

  tracking: {
    requires: ["maps", "auth"],
    records: [
      "vehicles",
      "positions"
    ]
  },

  booking: {
    requires: [],
    records: ["reservations"]
  },

  currency: {
    requires: ["ledger"],
    records: ["exchangeRates"]
  },

  domain: {
    requires: [],
    records: []
  }
};
