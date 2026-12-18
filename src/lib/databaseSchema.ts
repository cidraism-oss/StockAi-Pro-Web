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

      lines: "journalLines",

      reversalOf: "optionalRef:journals"
    },
    "sourceKey",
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

  transactions: record(
    "finance",
    {
      providerReference: "text",

      amountMinor: "uint",

      currency: "currency"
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
  ),

  stockMovements: record(
    "operations",
    {
      sku: "text",

      delta: "nonzeroInt",

      sourceKey: "text"
    },
    "sku",
    true
  )
};

export const modules: Record<
  string,
  {
    requires: string[];

    records: (keyof typeof schema)[];
  }
> = {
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
    requires: [
      "files",
      "auth"
    ],

    records: ["extractions"]
  },

  ledger: {
    requires: ["auth"],

    records: [
      "accounts",
      "journals"
    ]
  },

  payroll: {
    requires: ["ledger"],

    records: [
      "employees",
      "payRuns"
    ]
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
    requires: [
      "maps",
      "auth"
    ],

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

  stock: {
    requires: ["auth"],

    records: ["stockMovements"]
  },

  domain: {
    requires: [],

    records: []
  }
};
