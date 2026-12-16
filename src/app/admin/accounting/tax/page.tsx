"use client";

import {
  useEffect,
  useState
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "../../../../lib/clientAuth";

import type {
  review
} from "../../../../lib/taxReview";

type Result = ReturnType<typeof review>;

const style =
  "block rounded bg-slate-800 p-2";

const rand = (n: number) =>
  (n / 100).toLocaleString(
    "en-ZA",
    {
      style: "currency",
      currency: "ZAR"
    }
  );

export default function Page() {
  const [user, set] =
    useState<User | null>(null);

  useEffect(() => {
    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,
        set
      );
    }
  }, []);

  return user ? (
    <Desk
      key={user.uid}
      user={user}
    />
  ) : (
    <p>Sign in as owner.</p>
  );
}

function Desk({
  user
}: {
  user: User;
}) {
  const [result, show] =
    useState<Result>();

  const [busy, wait] =
    useState(false);

  const [error, tell] =
    useState("");

  async function load(
    form: HTMLFormElement
  ) {
    const f = new FormData(form);

    const q = new URLSearchParams();

    f.forEach(
      (v, k) => q.set(k, String(v))
    );

    wait(true);

    show(undefined);

    tell("");

    try {
      const res = await fetch(
        "/api/admin/accounting/tax?" + q,
        {
          headers: {
            Authorization:
              "Bearer " +
              await user.getIdToken()
          },

          cache: "no-store"
        }
      );

      const data = await res.json();

      if (!res.ok) {
        throw Error(data.error);
      }

      show(data);
    } catch (e) {
      tell(
        e instanceof Error
          ? e.message
          : "Unavailable"
      );
    } finally {
      wait(false);
    }
  }

  return (
    <main
      className="
        mx-auto
        max-w-6xl
        space-y-5
        p-6
        text-white
        print:text-black
      "
    >
      <h1 className="text-3xl">
        StockAI-Pro · SARS working papers
      </h1>

      <form
        className="print:hidden"
        onChange={() => {
          show(undefined);
          tell("");
        }}
        onSubmit={e => {
          e.preventDefault();

          void load(e.currentTarget);
        }}
      >
        <fieldset
          disabled={busy}
          className="
            flex
            flex-wrap
            items-end
            gap-4
          "
        >
          <label>
            Worksheet

            <select
              className={style}
              name="mode"
            >
              <option value="vat">
                VAT201
              </option>

              <option value="pay">
                EMP201 / EMP501 / Employee totals
              </option>
            </select>
          </label>

          <label>
            From

            <input
              required
              type="month"
              name="from"
              className={style}
            />
          </label>

          <label>
            Through

            <input
              required
              type="month"
              name="to"
              className={style}
            />
          </label>

          <button
            className="
              rounded
              bg-cyan-800
              p-2
            "
          >
            {busy
              ? "Checking…"
              : "Prepare worksheet"}
          </button>
        </fieldset>
      </form>

      {error && (
        <p role="alert">
          {error}
        </p>
      )}

      {result && (
        <Sheet r={result} />
      )}
    </main>
  );
}

function Sheet({
  r
}: {
  r: Result;
}) {
  const [values, set] = useState<
    Record<string, string>
  >({});

  const period =
    r.months[0] +
    " through " +
    r.months[r.months.length - 1];

  const names = r.vat
    ? [
        "Declared net VAT",
        "Allocated payment"
      ]
    : [
        "Declared total before ETI",
        "Certificate PAYE",
        "Net declared after adjustments",
        "Allocated payment"
      ];

  function read(i: number) {
    const x = values[names[i]] ?? "";

    return /^-?\d{1,12}(\.\d{1,2})?$/.test(x)
      ? Math.round(Number(x) * 100)
      : null;
  }

  const declared = read(0);

  const cert = read(1);

  const net = r.vat
    ? declared
    : read(2);

  const paid = read(
    names.length - 1
  );

  const compare: (string | number)[][] = [
    [
      "Comparison",
      "ZAR"
    ]
  ];

  names.forEach(
    (name, i) =>
      compare.push([
        name,
        read(i) ?? "Unverified"
      ])
  );

  if (declared !== null) {
    compare.push([
      "Records less declared",
      r.total - declared
    ]);
  }

  if (
    !r.vat &&
    cert !== null
  ) {
    compare.push([
      "Payroll PAYE less certificate PAYE",
      r.paye - cert
    ]);
  }

  if (
    net !== null &&
    paid !== null
  ) {
    compare.push([
      "Net declaration less payment",
      net - paid
    ]);
  }

  const tables = {
    ...r.tables,

    [
      r.vat
        ? "VAT comparison"
        : "EMP501 comparison"
    ]: compare
  };

  const title = r.vat
    ? "VAT worksheet"
    : "Payroll worksheet";

  function download() {
    const rows: (string | number)[][] = [
      [
        "Draft",
        title,
        period,
        "ZAR"
      ],

      ...r.warnings.map(w => [w]),

      [
        "Recorded total",
        r.total
      ]
    ];

    for (
      const [name, table] of
      Object.entries(tables)
    ) {
      rows.push(
        [],
        [name],
        ...table
      );
    }

    const csv = rows
      .map(row =>
        row
          .map(x =>
            typeof x === "number"
              ? (x / 100).toFixed(2)
              : '"' +
                (
                  /^[=+@-]|^\d+$/.test(x)
                    ? "'"
                    : ""
                ) +
                x.replaceAll('"', '""') +
                '"'
          )
          .join(",")
      )
      .join("\r\n");

    const a = document.createElement("a");

    a.href = URL.createObjectURL(
      new Blob(
        [
          "\uFEFF",
          csv
        ],
        {
          type: "text/csv;charset=utf-8"
        }
      )
    );

    a.download =
      title +
      " " +
      period +
      ".csv";

    a.click();

    setTimeout(
      () => URL.revokeObjectURL(a.href),
      1000
    );
  }

  return (
    <section className="space-y-4">
      <h2 className="text-xl">
        Draft · {title} · {period}
      </h2>

      <p>
        {r.vat
          ? "Recorded VAT difference"
          : "Payroll total before ETI"}
        {" · "}
        {rand(r.total)}
      </p>

      {r.warnings.map(w => (
        <p
          key={w}
          className="
            text-amber-200
            print:text-black
          "
        >
          {w}
        </p>
      ))}

      <p>
        Differences require review.
        This worksheet cannot confirm SARS
        balances or submit returns.
      </p>

      <div className="print:hidden">
        <p>
          Optional comparison figures in rand.
          These clear when you reload.
          Use a decimal point.
        </p>

        <div
          className="
            grid
            gap-3
            md:grid-cols-2
          "
        >
          {names.map((name, i) => (
            <label key={name}>
              {name}

              <input
                className={style}
                value={values[name] ?? ""}
                onChange={e =>
                  set({
                    ...values,
                    [name]: e.target.value
                  })
                }
              />

              {values[name] &&
                read(i) === null &&
                "Check amount"}
            </label>
          ))}
        </div>
      </div>

      {Object.entries(tables).map(
        ([name, table]) => (
          <div
            key={name}
            className="overflow-x-auto"
          >
            <h3 className="text-lg">
              {name}
            </h3>

            <table
              className="
                w-full
                print:table-fixed
                print:text-xs
              "
            >
              <thead>
                <tr>
                  {table[0].map(x => (
                    <th
                      className="p-2 text-left"
                      key={x}
                    >
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {table
                  .slice(1)
                  .map((row, i) => (
                    <tr
                      key={i}
                      className="border-t"
                    >
                      {row.map((x, j) => (
                        <td
                          key={j}
                          className="
                            break-all
                            p-2
                          "
                        >
                          {typeof x === "number"
                            ? rand(x)
                            : x}
                        </td>
                      ))}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )
      )}

      <div
        className="
          flex
          gap-6
          print:hidden
        "
      >
        <button onClick={download}>
          Export draft CSV
        </button>

        <button
          onClick={() => window.print()}
        >
          Print or save PDF
        </button>
      </div>
    </section>
  );
}
