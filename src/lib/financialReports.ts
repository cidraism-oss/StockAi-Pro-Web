import {
  chart,
  valid,
  type Entry
} from "./finance";

type Account = keyof typeof chart;

type Row = (string | number)[];

const accounts = Object.keys(
  chart
) as Account[];

export function reports(
  entries: Entry[],
  month: string,
  start: number
) {
  if (
    !/^20\d\d-(0[1-9]|1[012])$/.test(month) ||
    !Number.isInteger(start) ||
    start < 1 ||
    start > 12 ||
    entries.length > 10000
  ) {
    throw Error("Invalid period or size");
  }

  const [year, m] = month
    .split("-")
    .map(Number);

  const fy =
    (year - Number(m < start)) +
    "-" +
    String(start).padStart(2, "0");

  const previous = new Date(
    Date.UTC(year, m - 2, 1)
  )
    .toISOString()
    .slice(0, 7);

  const seen = new Set<string>();

  for (const e of entries) {
    if (!valid(e) || seen.has(e.ref)) {
      throw Error("Invalid journal");
    }

    seen.add(e.ref);
  }

  const all = entries
    .filter(
      e => e.date.slice(0, 7) <= month
    )
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        a.ref.localeCompare(b.ref)
    );

  const current = all.filter(
    e => e.date.startsWith(month)
  );

  const prior = all.filter(
    e => e.date.startsWith(previous)
  );

  const ytd = all.filter(
    e => e.date >= fy
  );

  function totals(rows: Entry[]) {
    const dr = (a: Account) =>
      rows.reduce(
        (n, e) =>
          n +
          (e.debit === a ? e.cents : 0),
        0
      );

    const cr = (a: Account) =>
      rows.reduce(
        (n, e) =>
          n +
          (e.credit === a ? e.cents : 0),
        0
      );

    const net = (a: Account) =>
      dr(a) - cr(a);

    const group = (kind: string) =>
      accounts.reduce(
        (n, a) =>
          n +
          (
            chart[a] === kind
              ? net(a)
              : 0
          ),
        0
      );

    const revenue = -group("income");

    const costs = group("expense");

    return {
      dr,
      cr,
      net,
      revenue,
      costs,
      result: revenue - costs,
      assets: group("asset"),
      liabilities: -group("liability"),
      capital: -group("equity")
    };
  }

  const p = totals(prior);

  const c = totals(current);

  const y = totals(ytd);

  const b = totals(all);

  const periods = [p, c, y];

  const income: Row[] = [
    [
      "Recorded performance",
      previous,
      month,
      "Since " + fy
    ]
  ];

  for (const kind of [
    "income",
    "expense"
  ]) {
    for (
      const a of accounts.filter(
        a => chart[a] === kind
      )
    ) {
      income.push([
        a,

        ...periods.map(
          t =>
            t.net(a) *
            (kind === "income" ? -1 : 1)
        )
      ]);
    }

    income.push(
      kind === "income"
        ? [
            "Revenue",
            ...periods.map(
              t => t.revenue
            )
          ]
        : [
            "Expenses",
            ...periods.map(
              t => t.costs
            )
          ]
    );
  }

  income.push([
    "Result",
    ...periods.map(t => t.result)
  ]);

  const trial: Row[] = [
    [
      "Account",
      "Opening +/-",
      "Debits",
      "Credits",
      "Closing Dr",
      "Closing Cr"
    ]
  ];

  let debit = 0;

  let credit = 0;

  let dr = 0;

  let cr = 0;

  for (const a of accounts) {
    const d = Math.max(
      0,
      b.net(a)
    );

    const k = Math.max(
      0,
      -b.net(a)
    );

    debit += c.dr(a);

    credit += c.cr(a);

    dr += d;

    cr += k;

    trial.push([
      a,
      b.net(a) - c.net(a),
      c.dr(a),
      c.cr(a),
      d,
      k
    ]);
  }

  trial.push([
    "Total",
    0,
    debit,
    credit,
    dr,
    cr
  ]);

  const equity = b.capital + b.result;

  if (
    dr !== cr ||
    debit !== credit ||
    b.assets !== b.liabilities + equity
  ) {
    throw Error("Unbalanced journal");
  }

  const balance: Row[] = [
    [
      "Position at " + month + " end",
      "Amount"
    ]
  ];

  for (const a of accounts) {
    if (chart[a] === "asset") {
      balance.push([
        a,
        b.net(a)
      ]);
    }

    if (chart[a] === "liability") {
      balance.push([
        a,
        -b.net(a)
      ]);
    }
  }

  balance.push(
    [
      "Total assets",
      b.assets
    ],
    [
      "Liabilities",
      b.liabilities
    ],
    [
      "Capital",
      b.capital
    ],
    [
      "Prior years' result",
      b.result - y.result
    ],
    [
      "Year-to-date result",
      y.result
    ],
    [
      "Equity",
      equity
    ],
    [
      "Liabilities and equity",
      b.liabilities + equity
    ]
  );

  const bank: Row[] = [
    [
      "Bank movement",
      "Amount"
    ],
    [
      "Opening",
      b.net("Bank") - c.net("Bank")
    ],
    [
      "Receipts",
      c.dr("Bank")
    ],
    [
      "Payments",
      -c.cr("Bank")
    ],
    [
      "Movement",
      c.net("Bank")
    ],
    [
      "Closing",
      b.net("Bank")
    ]
  ];

  const ledger: Row[] = [
    [
      "Date",
      "Reference",
      "Debit",
      "Credit",
      "Amount"
    ],

    ...current.map(e => [
      e.date,
      e.ref,
      e.debit,
      e.credit,
      e.cents
    ])
  ];

  const biggest = accounts
    .filter(
      a =>
        chart[a] === "expense" &&
        c.net(a) > 0
    )
    .sort(
      (a, b) =>
        c.net(b) - c.net(a)
    )[0];

  return {
    month,
    fy,

    count: current.length,

    prior: prior.length,

    change:
      prior.length && current.length
        ? c.result - p.result
        : null,

    largest: biggest
      ? {
          name: biggest,
          value: c.net(biggest)
        }
      : null,

    revenue: c.revenue,

    result: c.result,

    bank: c.net("Bank"),

    tables: {
      income,
      balance,
      trial,
      bank,
      ledger
    }
  };
}
