export const chart = {
  Bank: "asset",
  Receivables: "asset",
  Clearing: "asset",

  Payables: "liability",
  PayrollDue: "liability",

  Capital: "equity",

  Subscriptions: "income",
  Builds: "income",
  Services: "income",

  Hosting: "expense",
  AI: "expense",
  Payroll: "expense",
  Fees: "expense",
  OtherCosts: "expense"
} as const;

type Account = keyof typeof chart;

export type Entry = {
  ref: string;
  date: string;
  debit: Account;
  credit: Account;
  cents: number;
};

export function valid(e: Entry) {
  return (
    e &&
    typeof e.ref === "string" &&
    /^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(e.ref) &&
    typeof e.date === "string" &&
    /^20\d\d-\d\d-\d\d$/.test(e.date) &&
    Number.isFinite(Date.parse(e.date)) &&
    new Date(e.date)
      .toISOString()
      .startsWith(e.date) &&
    [e.debit, e.credit].every(
      k =>
        typeof k === "string" &&
        Object.prototype.hasOwnProperty.call(
          chart,
          k
        )
    ) &&
    e.debit !== e.credit &&
    Number.isSafeInteger(e.cents) &&
    e.cents > 0 &&
    e.cents < 1e10
  );
}

export function analyse(rows: Entry[]) {
  const balances = new Map<Account, number>();

  const seen = new Set<string>();

  if (rows.length > 5000) {
    throw Error("Period too large");
  }

  for (const e of rows) {
    if (!valid(e) || seen.has(e.ref)) {
      throw Error("Review journal");
    }

    seen.add(e.ref);

    balances.set(
      e.debit,
      (balances.get(e.debit) ?? 0) + e.cents
    );

    balances.set(
      e.credit,
      (balances.get(e.credit) ?? 0) - e.cents
    );
  }

  let income = 0;

  let expenses = 0;

  let largest = 0;

  let driver = "";

  for (const [name, value] of balances) {
    if (chart[name] === "income") {
      income -= value;
    }

    if (chart[name] === "expense") {
      expenses += value;

      if (value > largest) {
        driver = name;
        largest = value;
      }
    }
  }

  return {
    count: rows.length,
    income,
    expenses,
    profit: income - expenses,
    bank: balances.get("Bank") ?? 0,
    driver,
    largest
  };
}

type Summary = ReturnType<typeof analyse>;

export function answer(
  question: string,
  now: Summary,
  prior: Summary,
  money: (n: number) => string
) {
  if (!now.count) {
    return "No entries for the selected month.";
  }

  const q = question.toLowerCase();

  if (/compare|change|trend/.test(q)) {
    if (!prior.count) {
      return "No prior month entries to compare.";
    }

    return (
      "Change from previous month in recorded profit " +
      money(now.profit - prior.profit) +
      ". Revenue change " +
      money(now.income - prior.income) +
      ". Expense change " +
      money(now.expenses - prior.expenses) +
      "."
    );
  }

  if (/largest|biggest|highest/.test(q)) {
    return now.driver
      ? "Largest net expense category " +
          now.driver +
          " " +
          money(now.largest)
      : "No positive net expense category.";
  }

  if (/bank|cash/.test(q)) {
    return (
      "Net bank movement " +
      money(now.bank)
    );
  }

  if (/profit|loss/.test(q)) {
    return (
      "Recorded result " +
      money(now.profit)
    );
  }

  if (/revenue|income|sales/.test(q)) {
    return (
      "Revenue " +
      money(now.income)
    );
  }

  if (/expense|cost/.test(q)) {
    return (
      "Expenses " +
      money(now.expenses)
    );
  }

  return (
    "Ask about profit, revenue, expenses, " +
    "largest cost, bank movement or compare."
  );
}
