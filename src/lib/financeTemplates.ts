import "server-only";

const common = String.raw`
function check(ok: unknown): asserts ok {
  if (!ok) {
    throw Error(
      "Invalid finance input or failed reference check"
    );
  }
}

function integer(n: number) {
  check(Number.isSafeInteger(n));

  return n;
}

function amount(n: number) {
  check(integer(n) >= 0);

  return n;
}

function key(s: string) {
  check(
    typeof s === "string" &&
    /^[A-Za-z0-9_-]{1,100}$/.test(s)
  );

  return s;
}

function unique(
  rows: {
    id: string;
    currency?: string;
  }[]
) {
  check(
    rows.every(
      r =>
        r.currency === undefined ||
        r.currency === "ZAR"
    )
  );

  check(rows.length <= 10000);

  check(
    new Set(
      rows.map(r => key(r.id))
    ).size === rows.length
  );
}

function ratio(
  n: number,
  factor: number,
  denominator: number
) {
  check(amount(denominator) > 0);

  const product =
    BigInt(integer(n)) *
    BigInt(amount(factor));

  const d = BigInt(denominator);

  const abs =
    product < 0n
      ? -product
      : product;

  const rounded =
    (abs + d / 2n) / d;

  return integer(
    Number(
      product < 0n
        ? -rounded
        : rounded
    )
  );
}

function date(s: string) {
  check(
    typeof s === "string" &&

    /^\d{4}-\d\d-\d\d$/.test(s) &&

    Number.isFinite(
      Date.parse(s)
    ) &&

    new Date(s)
      .toISOString()
      .slice(0, 10) === s
  );

  return s;
}
`;

const balances = String.raw`
type Bill = {
  id: string;
  party: string;
  totalMinor: number;
};

type Allocation = {
  id: string;
  billId: string;
  amountMinor: number;
};

export function outstanding(
  bills: Bill[],
  payments: Allocation[]
) {
  unique(bills);

  unique(payments);

  const left = new Map(
    bills.map(
      b => [
        b.id,
        amount(b.totalMinor)
      ]
    )
  );

  for (const p of payments) {
    const open = left.get(
      key(p.billId)
    );

    check(
      open !== undefined &&

      amount(p.amountMinor) > 0 &&

      p.amountMinor <= open
    );

    left.set(
      p.billId,
      open - p.amountMinor
    );
  }

  const parties =
    new Map<string, number>();

  let totalMinor = 0;

  for (const b of bills) {
    const remaining =
      left.get(b.id)!;

    const party = key(b.party);

    parties.set(
      party,

      amount(
        (parties.get(party) ?? 0) +
        remaining
      )
    );

    totalMinor = amount(
      totalMinor + remaining
    );
  }

  return {
    totalMinor,

    parties: Array.from(
      parties,

      ([party, balanceMinor]) => ({
        party,
        balanceMinor
      })
    )
  };
}
`;

const bodies: Record<string, string> = {
  // GENERAL LEDGER

  ledger: String.raw`
type Line = {
  accountId: string;
  debitMinor: number;
  creditMinor: number;
};

export type Journal = {
  id: string;
  day: string;
  lines: Line[];
};

export function trialBalance(
  rows: Journal[]
) {
  unique(rows);

  const balances =
    new Map<string, number>();

  let turnoverMinor = 0;

  for (const row of rows) {
    date(row.day);

    check(
      row.lines.length >= 2 &&
      row.lines.length <= 1000
    );

    let debit = 0;
    let credit = 0;

    for (const line of row.lines) {
      const account =
        key(line.accountId);

      const d =
        amount(line.debitMinor);

      const c =
        amount(line.creditMinor);

      check(
        (d > 0) !== (c > 0)
      );

      debit = amount(debit + d);

      credit = amount(credit + c);

      balances.set(
        account,

        integer(
          (balances.get(account) ?? 0) +
          (d - c)
        )
      );
    }

    check(debit === credit);

    turnoverMinor = amount(
      turnoverMinor + debit
    );
  }

  return {
    turnoverMinor,

    accounts: Array.from(
      balances,

      ([accountId, netDebitMinor]) => ({
        accountId,
        netDebitMinor
      })
    )
  };
}

export async function preview() {
  const result = trialBalance([
    {
      id: "J1",

      day: "2026-01-10",

      lines: [
        {
          accountId: "bank",

          debitMinor: 12500,

          creditMinor: 0
        },

        {
          accountId: "sales",

          debitMinor: 0,

          creditMinor: 12500
        }
      ]
    }
  ]);

  check(
    result.turnoverMinor === 12500 &&

    result.accounts[1].netDebitMinor ===
      -12500
  );

  return {
    currency: "ZAR",

    ...result
  };
}
`,

  // MANAGEMENT REPORTING

  reports: String.raw`
import {
  trialBalance,
  type Journal
} from "./ledger";

type Group =
  | "sales"
  | "direct"
  | "overhead"
  | "other";

export function report(
  rows: Journal[],

  groups: Record<string, Group>,

  from: string,

  to: string
) {
  check(
    date(from) <= date(to)
  );

  unique(rows);

  const period = rows.filter(
    r =>
      date(r.day) >= from &&
      r.day <= to
  );

  const result =
    trialBalance(period);

  const totals = {
    sales: 0,

    direct: 0,

    overhead: 0,

    other: 0
  };

  for (const a of result.accounts) {
    check(
      Object.hasOwn(
        groups,
        a.accountId
      )
    );

    const group =
      groups[a.accountId];

    check(
      Object.hasOwn(
        totals,
        group
      )
    );

    totals[group] = integer(
      totals[group] +
      a.netDebitMinor
    );
  }

  const revenueMinor =
    -totals.sales;

  const grossMinor = integer(
    revenueMinor - totals.direct
  );

  return {
    from,

    to,

    revenueMinor,

    directMinor: totals.direct,

    grossMinor,

    overheadMinor: totals.overhead,

    operatingMinor: integer(
      grossMinor - totals.overhead
    ),

    grossMarginBps:
      revenueMinor > 0

        ? ratio(
            grossMinor,

            10000,

            revenueMinor
          )

        : null
  };
}

export async function preview() {
  const result = report(
    [
      {
        id: "J1",

        day: "2026-01-10",

        lines: [
          {
            accountId: "sales",
            debitMinor: 0,
            creditMinor: 10000
          },

          {
            accountId: "bank",
            debitMinor: 5500,
            creditMinor: 0
          },

          {
            accountId: "materials",
            debitMinor: 4000,
            creditMinor: 0
          },

          {
            accountId: "rent",
            debitMinor: 500,
            creditMinor: 0
          }
        ]
      }
    ],

    {
      sales: "sales",

      materials: "direct",

      rent: "overhead",

      bank: "other"
    },

    "2026-01-01",

    "2026-01-31"
  );

  check(
    result.grossMinor === 6000 &&

    result.grossMarginBps === 6000 &&

    result.operatingMinor === 5500
  );

  return {
    currency: "ZAR",

    ...result
  };
}
`,

  // CUSTOMER RECEIVABLES

  invoices: balances + String.raw`
export async function preview() {
  const result = outstanding(
    [
      {
        id: "I1",

        party: "C1",

        totalMinor: 11500
      }
    ],

    [
      {
        id: "R1",

        billId: "I1",

        amountMinor: 3000
      }
    ]
  );

  check(
    result.totalMinor === 8500 &&

    result.parties[0].balanceMinor ===
      8500
  );

  return {
    currency: "ZAR",

    receivables: result
  };
}
`,

  // SUPPLIER PAYABLES

  suppliers: balances + String.raw`
export async function preview() {
  const result = outstanding(
    [
      {
        id: "B1",

        party: "S1",

        totalMinor: 5000
      },

      {
        id: "B2",

        party: "S1",

        totalMinor: 2500
      }
    ],

    [
      {
        id: "P1",

        billId: "B1",

        amountMinor: 2000
      }
    ]
  );

  check(
    result.totalMinor === 5500 &&

    result.parties[0].balanceMinor ===
      5500
  );

  return {
    currency: "ZAR",

    payables: result
  };
}
`,

  // PRODUCT AND MANUFACTURING COSTING

  costing: String.raw`
type Input = {
  id: string;
  quantity: number;
  unitMinor: number;
};

export function cost(
  inputs: Input[],
  units: number
) {
  unique(inputs);

  check(
    inputs.length &&
    amount(units) > 0
  );

  let totalMinor = 0;

  for (const i of inputs) {
    check(
      amount(i.quantity) > 0
    );

    totalMinor = amount(
      totalMinor +

      amount(
        i.quantity *
        amount(i.unitMinor)
      )
    );
  }

  return {
    totalMinor,

    units,

    unitMinor:
      ratio(
        totalMinor,
        1,
        units
      ),

    roundingDifferenceMinor:
      integer(
        totalMinor -

        integer(
          ratio(
            totalMinor,
            1,
            units
          ) * units
        )
      )
  };
}

export async function preview() {
  const result = cost(
    [
      {
        id: "material",

        quantity: 3,

        unitMinor: 1050
      },

      {
        id: "labour",

        quantity: 1,

        unitMinor: 851
      }
    ],

    2
  );

  check(
    result.totalMinor === 4001 &&

    result.unitMinor === 2001
  );

  return {
    currency: "ZAR",

    ...result
  };
}
`,

  // PAYROLL SUMMARIES

  payroll: String.raw`
type Pay = {
  id: string;
  period: string;
  grossMinor: number;
  netMinor: number;
};

export function payroll(
  rows: Pay[],
  period: string
) {
  unique(rows);

  check(
    /^\d{4}-(0[1-9]|1[0-2])$/.test(
      period
    )
  );

  let grossMinor = 0;

  let netMinor = 0;

  let count = 0;

  for (const row of rows) {
    check(
      row.period === period &&

      amount(row.netMinor) <=
        amount(row.grossMinor)
    );

    grossMinor = amount(
      grossMinor + row.grossMinor
    );

    netMinor = amount(
      netMinor + row.netMinor
    );

    count++;
  }

  return {
    period,

    count,

    grossMinor,

    netMinor,

    deductionsMinor:
      grossMinor - netMinor
  };
}

export async function preview() {
  const result = payroll(
    [
      {
        id: "P1",

        period: "2026-01",

        grossMinor: 250000,

        netMinor: 230000
      }
    ],

    "2026-01"
  );

  check(
    result.deductionsMinor === 20000
  );

  return {
    currency: "ZAR",

    ...result
  };
}
`,

  // BANK RECONCILIATION

  bank: String.raw`
type Statement = {
  id: string;
  signedMinor: number;
};

type Match = {
  id: string;
  lineId: string;
  signedMinor: number;
};

export function reconcile(
  lines: Statement[],
  matches: Match[]
) {
  unique(lines);

  unique(matches);

  const open = new Map(
    lines.map(line => {
      check(
        integer(line.signedMinor) !== 0
      );

      return [
        line.id,
        line.signedMinor
      ] as const;
    })
  );

  for (const match of matches) {
    const remaining =
      open.get(key(match.lineId));

    const value =
      integer(match.signedMinor);

    check(
      remaining !== undefined &&

      value !== 0 &&

      Math.sign(remaining) ===
        Math.sign(value)
    );

    check(
      Math.abs(value) <=
        Math.abs(remaining)
    );

    open.set(
      match.lineId,

      remaining - value
    );
  }

  const unmatched =
    Array.from(
      open,

      ([id, remainingMinor]) => ({
        id,

        remainingMinor
      })
    ).filter(
      row => row.remainingMinor !== 0
    );

  return {
    matchedCount:
      lines.length - unmatched.length,

    unmatched
  };
}

export async function preview() {
  const result = reconcile(
    [
      {
        id: "L1",

        signedMinor: -8000
      },

      {
        id: "L2",

        signedMinor: 6000
      }
    ],

    [
      {
        id: "M1",

        lineId: "L1",

        signedMinor: -8000
      }
    ]
  );

  check(
    result.matchedCount === 1 &&

    result.unmatched[0]
      .remainingMinor === 6000
  );

  return {
    currency: "ZAR",

    ...result
  };
}
`,

  // INVENTORY AND STOCK VALUATION

  stock: String.raw`
type Move = {
  id: string;

  sku: string;

  location: string;

  delta: number;

  unitCostMinor: number;
};

export function inventory(
  rows: Move[]
) {
  unique(rows);

  const groups = new Map<
    string,

    {
      sku: string;

      location: string;

      units: number;

      valueMinor: number;
    }
  >();

  for (const row of rows) {
    const sku = key(row.sku);

    const location =
      key(row.location);

    const name =
      sku + "/" + location;

    const item =
      groups.get(name) ?? {
        sku,

        location,

        units: 0,

        valueMinor: 0
      };

    const delta =
      integer(row.delta);

    check(delta !== 0);

    item.units = amount(
      item.units + delta
    );

    item.valueMinor = amount(
      item.valueMinor +

      integer(
        delta *
        amount(row.unitCostMinor)
      )
    );

    check(
      item.units > 0 ||
      item.valueMinor === 0
    );

    groups.set(name, item);
  }

  return [
    ...groups.values()
  ];
}

export async function preview() {
  const base = {
    sku: "A",

    location: "W1",

    unitCostMinor: 1250
  };

  const items = inventory([
    {
      ...base,

      id: "IN",

      delta: 10
    },

    {
      ...base,

      id: "OUT",

      delta: -3
    }
  ]);

  check(
    items[0].units === 7 &&

    items[0].valueMinor === 8750
  );

  return {
    currency: "ZAR",

    items
  };
}
`,

  // VERSIONED PERCENTAGE TAX DRAFTS

  tax: String.raw`
type Rule = {
  version: string;

  jurisdiction: string;

  category: string;

  from: string;

  to: string;

  rateBps: number;
};

type TaxLine = {
  id: string;

  day: string;

  category: string;

  baseMinor: number;
};

export function taxDraft(
  lines: TaxLine[],

  rule: Rule
) {
  unique(lines);

  key(rule.version);

  key(rule.jurisdiction);

  key(rule.category);

  check(
    date(rule.from) <=
      date(rule.to) &&

    amount(rule.rateBps) <= 10000
  );

  let baseMinor = 0;

  let taxMinor = 0;

  for (const line of lines) {
    check(
      line.category === rule.category &&

      date(line.day) >= rule.from &&

      line.day <= rule.to
    );

    baseMinor = amount(
      baseMinor +

      amount(line.baseMinor)
    );

    taxMinor = amount(
      taxMinor +

      ratio(
        line.baseMinor,

        rule.rateBps,

        10000
      )
    );
  }

  return {
    rule: {
      ...rule
    },

    baseMinor,

    taxMinor,

    totalMinor: amount(
      baseMinor + taxMinor
    )
  };
}

export async function preview() {
  const result = taxDraft(
    [
      {
        id: "T1",

        day: "2026-01-05",

        category: "sample",

        baseMinor: 10000
      }
    ],

    {
      version: "demo-v1",

      jurisdiction: "DEMO",

      category: "sample",

      from: "2026-01-01",

      to: "2026-01-31",

      rateBps: 1500
    }
  );

  check(
    result.taxMinor === 1500 &&

    result.totalMinor === 11500
  );

  return {
    currency: "ZAR",

    draft: result
  };
}
`
};

export function financeTemplate(
  path: string
) {
  const id =
    /^src\/server\/features\/([a-z]+)\.ts$/
      .exec(path)?.[1];

  return (
    id &&
    Object.hasOwn(bodies, id)
  )
    ? common + bodies[id]
    : null;
}
