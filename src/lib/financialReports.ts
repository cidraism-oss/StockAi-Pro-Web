import {
  chart,
  valid,
  type Entry
} from "./finance";

type A = keyof typeof chart;

type Table = (string | number)[][];

export type Day = {
  count: number;
  dr: number[];
  cr: number[];
};

export type Days = Record<string, Day>;

const keys = Object.keys(chart) as A[];

export const schema = JSON.stringify(chart);

function safe(n: number) {
  if (!Number.isSafeInteger(n)) {
    throw Error("Invalid financial total");
  }

  return n;
}

function empty(): Day {
  return {
    count: 0,

    dr: keys.map(() => 0),

    cr: keys.map(() => 0)
  };
}

export function add(
  days: Days,
  e: Entry
) {
  if (!valid(e)) {
    throw Error("Invalid entry");
  }

  const d = days[e.date] ??= empty();

  d.count++;

  d.dr[keys.indexOf(e.debit)] += e.cents;

  d.cr[keys.indexOf(e.credit)] += e.cents;
}

function merge(
  target: Day,
  d: Day
) {
  if (
    d.dr.length !== keys.length ||
    d.cr.length !== keys.length ||
    !Number.isSafeInteger(d.count) ||
    d.count < 0
  ) {
    throw Error("Invalid summary");
  }

  target.count = safe(
    target.count + d.count
  );

  for (
    const side of ["dr", "cr"] as const
  ) {
    keys.forEach((_, i) => {
      if (safe(d[side][i]) < 0) {
        throw Error("Negative side");
      }

      target[side][i] = safe(
        target[side][i] + d[side][i]
      );
    });
  }
}

function sum(ns: number[]) {
  return ns.reduce(
    (a, b) => safe(a + b),
    0
  );
}

function totals(d: Day) {
  const dr = (a: A) =>
    d.dr[keys.indexOf(a)];

  const cr = (a: A) =>
    d.cr[keys.indexOf(a)];

  const net = (a: A) =>
    safe(dr(a) - cr(a));

  const group = (kind: string) =>
    sum(
      keys
        .filter(a => chart[a] === kind)
        .map(net)
    );

  if (sum(d.dr) !== sum(d.cr)) {
    throw Error("Unbalanced summary");
  }

  const revenue = -group("income");

  const costs = group("expense");

  return {
    dr,

    cr,

    net,

    revenue,

    costs,

    result: safe(revenue - costs),

    assets: group("asset"),

    liabilities: -group("liability"),

    capital: -group("equity")
  };
}

export function reports(
  days: Days,
  month: string,
  start: number
) {
  if (
    !/^20\d\d-(0[1-9]|1[012])$/.test(month) ||
    !Number.isInteger(start) ||
    start < 1 ||
    start > 12
  ) {
    throw Error("Invalid period");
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

  const all = empty();

  const ytd = empty();

  const current = empty();

  const prior = empty();

  const daily: Table = [
    [
      "Date",
      "Revenue",
      "Expenses",
      "Result",
      "Bank movement"
    ]
  ];

  const months = new Map<
    string,
    Day
  >();

  for (
    const date of Object.keys(days).sort()
  ) {
    if (
      !/^20\d\d-\d\d-\d\d$/.test(date) ||
      new Date(date)
        .toISOString()
        .slice(0, 10) !== date
    ) {
      throw Error("Bad date");
    }

    const k = date.slice(0, 7);

    if (k > month) {
      continue;
    }

    const d = days[date];

    merge(all, d);

    const t = totals(d);

    if (k >= fy) {
      merge(ytd, d);

      if (!months.has(k)) {
        months.set(k, empty());
      }

      merge(months.get(k)!, d);
    }

    if (k === previous) {
      merge(prior, d);
    }

    if (k === month) {
      merge(current, d);

      daily.push([
        date,
        t.revenue,
        t.costs,
        t.result,
        t.net("Bank")
      ]);
    }
  }

  const monthly: Table = [
    [
      "Month",
      "Revenue",
      "Expenses",
      "Result",
      "Bank movement"
    ]
  ];

  for (const [k, d] of months) {
    const t = totals(d);

    monthly.push([
      k,
      t.revenue,
      t.costs,
      t.result,
      t.net("Bank")
    ]);
  }

  const p = totals(prior);

  const c = totals(current);

  const y = totals(ytd);

  const b = totals(all);

  const periods = [p, c, y];

  const income: Table = [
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
      const a of keys.filter(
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
            ...periods.map(t => t.revenue)
          ]
        : [
            "Expenses",
            ...periods.map(t => t.costs)
          ]
    );
  }

  income.push([
    "Result",

    ...periods.map(t => t.result)
  ]);

  const trial: Table = [
    [
      "Account",
      "Opening +/-",
      "Debits",
      "Credits",
      "Closing Dr",
      "Closing Cr"
    ]
  ];

  let dr = 0;

  let cr = 0;

  for (const a of keys) {
    const d = Math.max(
      0,
      b.net(a)
    );

    const k = Math.max(
      0,
      -b.net(a)
    );

    dr = safe(dr + d);

    cr = safe(cr + k);

    trial.push([
      a,

      safe(
        b.net(a) - c.net(a)
      ),

      c.dr(a),

      c.cr(a),

      d,

      k
    ]);
  }

  trial.push([
    "Total",

    0,

    sum(current.dr),

    sum(current.cr),

    dr,

    cr
  ]);

  const equity = safe(
    b.capital + b.result
  );

  if (
    dr !== cr ||
    b.assets !== safe(
      b.liabilities + equity
    )
  ) {
    throw Error("Unbalanced");
  }

  const balance: Table = [
    [
      "Position at " + month + " end",
      "Amount"
    ]
  ];

  for (const a of keys) {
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
      safe(b.result - y.result)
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

  const bank: Table = [
    [
      "Bank movement",
      "Amount"
    ],

    [
      "Opening",
      safe(
        b.net("Bank") -
        c.net("Bank")
      )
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

  const biggest = keys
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

    count: current.count,

    prior: prior.count,

    change:
      prior.count && current.count
        ? safe(c.result - p.result)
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

      daily,

      monthly
    }
  };
}
