type Row = Record<string, any>;

type Table = (string | number)[][];

const money = (n: number) =>
  Number.isSafeInteger(n) &&
  n >= 0 &&
  n < 1e11;

export function review(
  vat: boolean,
  months: string[],
  rows: Row[]
) {
  const warnings: string[] = [];

  const tables: Record<string, Table> = {};

  const seen = new Set<string>();

  let total = 0;

  let paye = 0;

  if (rows.length > 5000) {
    throw Error("Too many rows");
  }

  if (!rows.length) {
    warnings.push(
      "No matching records. Do not infer a nil return."
    );
  }

  if (vat) {
    let output = 0;

    let input = 0;

    let reversed = 0;

    let manual = 0;

    const lines: Table = [
      [
        "Date",
        "Journal reference",
        "Tag",
        "Amount"
      ]
    ];

    for (const r of rows) {
      if (
        !money(r.cents) ||
        !r.cents ||
        seen.has(r.ref) ||
        !/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(
          r.ref
        ) ||
        !months.includes(
          r.date.slice(0, 7)
        ) ||
        new Date(r.date)
          .toISOString()
          .slice(0, 10) !== r.date
      ) {
        throw Error("Journal");
      }

      seen.add(r.ref);

      if (!r.tag) {
        manual++;

        continue;
      }

      if (
        [
          "sale",
          "earned",
          "refund",
          "deposit",
          "cost"
        ].includes(r.tag)
      ) {
        continue;
      }

      const pair =
        r.debit + "/" + r.credit;

      if (
        r.tag === "outputVAT" &&
        pair === "Clearing/Payables"
      ) {
        output += r.cents;
      } else if (
        r.tag === "reverseVAT" &&
        pair === "Payables/Clearing"
      ) {
        reversed += r.cents;
      } else if (
        r.tag === "inputVAT" &&
        [
          "Receivables/Bank",
          "Receivables/Clearing"
        ].includes(pair)
      ) {
        input += r.cents;
      } else {
        throw Error("VAT mapping");
      }

      lines.push([
        r.date,
        r.ref,
        r.tag,
        r.cents
      ]);
    }

    total = output - reversed - input;

    tables["VAT201 working totals"] = [
      [
        "Component",
        "ZAR"
      ],
      [
        "Output VAT",
        output
      ],
      [
        "Output reversals",
        -reversed
      ],
      [
        "Recorded input VAT",
        -input
      ],
      [
        "Difference",
        total
      ]
    ];

    tables["VAT evidence"] = lines;

    if (manual) {
      warnings.push(
        manual +
          " untagged journal entries excluded. Check manually."
      );
    }

    if (lines.length === 1) {
      warnings.push(
        "No tagged VAT entries."
      );
    }

    warnings.push(
      "Confirm vendor period, invoices, eligibility, adjustments and missing supplies."
    );
  } else {
    const monthly = new Map(
      months.map(m => [
        m,
        [0, 0, 0, 0, 0, 0]
      ])
    );

    const staff = new Map<
      string,
      number[]
    >();

    for (const r of rows) {
      const id =
        r.rep + "/" + r.month;

      const p = r.pay;

      if (
        !r.approvedAt ||
        !monthly.has(r.month) ||
        seen.has(id) ||
        !/^[A-Za-z0-9_-]{1,128}$/.test(
          r.rep
        ) ||
        !p
      ) {
        throw Error("Run");
      }

      seen.add(id);

      const amounts = [
        p.salary,
        p.commission,
        p.paye,
        p.uif,
        p.employerUIF,
        p.sdl
      ];

      if (
        !amounts.every(money) ||
        p.salary + p.commission !== p.gross ||
        !money(p.net) ||
        p.gross - p.paye - p.uif !== p.net
      ) {
        throw Error("Amounts");
      }

      if (!staff.has(r.rep)) {
        staff.set(
          r.rep,
          [0, 0, 0, 0, 0, 0]
        );
      }

      for (const a of [
        monthly.get(r.month)!,
        staff.get(r.rep)!
      ]) {
        amounts.forEach(
          (n, i) => a[i] += n
        );
      }
    }

    const summary: Table = [
      [
        "Month",
        "PAYE",
        "UIF both",
        "SDL",
        "Before ETI"
      ]
    ];

    for (
      const [
        m,
        [
          salary,
          comm,
          tax,
          u,
          employer,
          sdl
        ]
      ] of monthly
    ) {
      if (!salary && !comm) {
        warnings.push(
          m +
            " has no positive approved earnings."
        );

        continue;
      }

      const sum =
        tax + u + employer + sdl;

      summary.push([
        m,
        tax,
        u + employer,
        sdl,
        sum
      ]);

      total += sum;

      paye += tax;
    }

    tables["EMP201 by month"] =
      summary;

    tables["IRP5 and IT3(a) review"] = [
      [
        "Rep ID",
        "Salary",
        "Commission",
        "PAYE",
        "Staff UIF",
        "Employer UIF",
        "SDL"
      ],

      ...Array.from(
        staff,
        ([id, values]) => [
          id,
          ...values
        ]
      )
    ];

    warnings.push(
      "Approved runs only. Check staff coverage, ETI, adjustments and certificate details."
    );
  }

  return {
    vat,
    months,
    total,
    paye,
    tables,
    warnings
  };
}
