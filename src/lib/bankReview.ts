export type Movement = {
  date: string;
  ref: string;
  value: number;
};

export type Line = {
  date: string;
  ref: string;
  debit: string;
  credit: string;
  cents: number;
  receipt?: string;
};

export function amount(s: string) {
  if (
    typeof s !== "string" ||
    !/^-?\d{1,10}(\.\d{1,2})?$/.test(s)
  ) {
    throw Error(
      "Use signed rand amounts with a decimal point"
    );
  }

  return Math.round(
    Number(s) * 100
  );
}

function day(s: string) {
  return (
    /^20\d\d-\d\d-\d\d$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s)
      .toISOString()
      .slice(0, 10) === s
  );
}

export function statement(
  csv: string,
  month: string
) {
  const [header, ...rows] = csv
    .trim()
    .split(/\r?\n/);

  if (
    header.toLowerCase() !==
      "date,reference,amount" ||
    rows.length > 2000
  ) {
    throw Error(
      "Use date,reference,amount and at most 2,000 rows"
    );
  }

  return rows.map((line, i) => {
    const parts = line
      .split(",")
      .map(x => x.trim());

    const [date, ref, s] = parts;

    if (
      parts.length !== 3 ||
      !day(date) ||
      !date.startsWith(month + "-") ||
      !ref ||
      ref.length > 100 ||
      ref.includes('"')
    ) {
      throw Error(
        "Check CSV line " + (i + 2)
      );
    }

    const value = amount(s);

    if (!value) {
      throw Error(
        "Zero amount on line " + (i + 2)
      );
    }

    return {
      date,
      ref,
      value
    };
  });
}

export function reconcile(
  month: string,
  opening: number,
  closing: number,
  bank: Movement[],
  lines: Line[]
) {
  const grouped = new Map<
    string,
    Movement
  >();

  let bookOpen = 0;

  const seen = new Set<string>();

  for (const e of lines) {
    if (
      e.debit !== "Bank" &&
      e.credit !== "Bank"
    ) {
      continue;
    }

    if (
      !day(e.date) ||
      !Number.isSafeInteger(e.cents) ||
      e.cents <= 0 ||
      e.cents >= 1e10 ||
      !e.ref ||
      seen.has(e.ref) ||
      e.debit === e.credit
    ) {
      throw Error(
        "Invalid bank journal"
      );
    }

    seen.add(e.ref);

    const value =
      e.debit === "Bank"
        ? e.cents
        : -e.cents;

    if (
      e.date.slice(0, 7) < month
    ) {
      bookOpen += value;

      continue;
    }

    if (
      !e.date.startsWith(month + "-")
    ) {
      continue;
    }

    const key = e.receipt
      ? "receipt/" + e.receipt
      : "entry/" + e.ref;

    const old = grouped.get(key);

    if (
      old &&
      (
        old.date !== e.date ||
        Math.sign(old.value) !==
          Math.sign(value)
      )
    ) {
      throw Error(
        "Inconsistent receipt"
      );
    }

    grouped.set(key, {
      date: e.date,

      ref: e.receipt || e.ref,

      value:
        (old?.value ?? 0) + value
    });
  }

  const book = [
    ...grouped.values()
  ];

  const sum = (rows: Movement[]) =>
    rows.reduce(
      (n, r) => n + r.value,
      0
    );

  const key = (r: Movement) =>
    r.date + "/" + r.value;

  function index(rows: Movement[]) {
    const map = new Map<
      string,
      Movement[]
    >();

    for (const row of rows) {
      const k = key(row);

      if (!map.has(k)) {
        map.set(k, []);
      }

      map.get(k)!.push(row);
    }

    return map;
  }

  const a = index(bank);

  const b = index(book);

  const checks = bank.map(r => {
    const candidates =
      b.get(key(r)) ?? [];

    const single =
      a.get(key(r))!.length === 1 &&
      candidates.length === 1;

    const ref = single
      ? candidates[0].ref
      : "";

    const status =
      !candidates.length
        ? "Statement only"
        : !single
          ? "Ambiguous"
          : ref === r.ref
            ? "Exact"
            : "Check reference";

    return {
      ...r,

      status,

      bookRef: ref
    };
  });

  const outstanding = book.filter(
    r =>
      a.get(key(r))?.length !== 1 ||
      b.get(key(r))!.length !== 1
  );

  const totals = {
    opening,

    bookOpen,

    openingGap:
      opening - bookOpen,

    calculated:
      opening + sum(bank),

    closing,

    statementGap:
      closing - opening - sum(bank),

    bookClose:
      bookOpen + sum(book),

    closingGap:
      closing - bookOpen - sum(book)
  };

  const issues = checks.filter(
    r => r.status !== "Exact"
  ).length;

  return {
    totals,

    checks,

    outstanding,

    issues,

    balanced:
      bank.length > 0 &&
      !issues &&
      !outstanding.length &&
      !totals.openingGap &&
      !totals.statementGap &&
      !totals.closingGap
  };
}
