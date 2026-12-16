export const topics = [
  "summary",
  "revenue",
  "expenses",
  "result",
  "bank",
  "largest",
  "compare",
  "previous",
  "year",
  "unknown"
] as const;

export type Topic =
  typeof topics[number];

export type Snapshot = {
  month: string;
  fy: string;
  count: number;
  prior: number;

  revenue: number;
  result: number;
  bank: number;

  change: number | null;

  largest: {
    name: string;
    value: number;
  } | null;

  tables: {
    income: (string | number)[][];
  };
};

export function classify(
  text: string
): Topic {
  const q = text.toLowerCase();

  if (
    /tax|vat|sars|customer|forecast|predict|margin|invoice|transfer|post |payroll|balance|next month/.test(q)
  ) {
    return "unknown";
  }

  if (
    /compare|why|change|difference|trend|versus/.test(q)
  ) {
    return "compare";
  }

  if (
    /last month|previous month/.test(q)
  ) {
    return "previous";
  }

  if (
    /largest|biggest|highest|most expensive/.test(q)
  ) {
    return "largest";
  }

  if (
    /year to date|year-to-date|ytd/.test(q)
  ) {
    return "year";
  }

  if (
    /revenue|income|sales/.test(q)
  ) {
    return "revenue";
  }

  if (
    /expense|spend|cost/.test(q)
  ) {
    return "expenses";
  }

  if (
    /profit|loss|result/.test(q)
  ) {
    return "result";
  }

  if (
    /bank|cash/.test(q)
  ) {
    return "bank";
  }

  if (
    /summary|overview|performance|how did we do/.test(q)
  ) {
    return "summary";
  }

  return "unknown";
}

export function explain(
  r: Snapshot,
  t: Topic
) {
  function value(
    label: string,
    column: number
  ) {
    const n = r.tables.income.find(
      row => row[0] === label
    )?.[column];

    if (
      typeof n !== "number" ||
      !Number.isSafeInteger(n)
    ) {
      throw Error(
        "Check report format"
      );
    }

    return n;
  }

  const money = (n: number) =>
    (n / 100).toLocaleString(
      "en-ZA",
      {
        style: "currency",
        currency: "ZAR"
      }
    );

  const revenue = r.revenue;

  const costs = value(
    "Expenses",
    2
  );

  if (
    revenue - costs !== r.result
  ) {
    throw Error(
      "Report totals disagree"
    );
  }

  if (t === "year") {
    return (
      "From " +
      r.fy +
      " through " +
      r.month +
      ", recorded revenue " +
      money(value("Revenue", 3)) +
      ", expenses " +
      money(value("Expenses", 3)) +
      ", result " +
      money(value("Result", 3)) +
      ". Check for missing periods."
    );
  }

  if (!r.count) {
    return (
      "No journal entries for " +
      r.month +
      ". Check posting coverage."
    );
  }

  const prefix = r.month + " · ";

  switch (t) {
    case "revenue":
      return (
        prefix +
        "Recorded revenue " +
        money(revenue)
      );

    case "expenses":
      return (
        prefix +
        "Recorded expenses " +
        money(costs)
      );

    case "result":
      return (
        prefix +
        "Revenue " +
        money(revenue) +
        " less expenses " +
        money(costs) +
        " gives " +
        money(r.result)
      );

    case "bank":
      return (
        prefix +
        "Net bank movement " +
        money(r.bank)
      );

    case "largest":
      return (
        prefix +
        (
          r.largest
            ? "Largest net expense category " +
              r.largest.name +
              " at " +
              money(r.largest.value)
            : "No positive net expense category."
        )
      );

    case "previous":
      return r.prior
        ? r.tables.income[0][1] +
            " · Revenue " +
            money(value("Revenue", 1)) +
            ", expenses " +
            money(value("Expenses", 1)) +
            ", result " +
            money(value("Result", 1))
        : "No prior month entries.";

    case "compare":
      if (
        !r.prior ||
        r.change === null
      ) {
        return (
          "No prior month entries to compare."
        );
      }

      return (
        prefix +
        "Compared with " +
        r.tables.income[0][1] +
        ", revenue changed by " +
        money(
          revenue - value("Revenue", 1)
        ) +
        ", expenses by " +
        money(
          costs - value("Expenses", 1)
        ) +
        " and the result by " +
        money(r.change) +
        "."
      );

    case "summary":
      return (
        prefix +
        "Revenue " +
        money(revenue) +
        ", expenses " +
        money(costs) +
        ", result " +
        money(r.result) +
        ", bank movement " +
        money(r.bank) +
        "."
      );

    default:
      return (
        "Choose a supported question. " +
        "No action was taken."
      );
  }
}
