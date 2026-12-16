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

import {
  useLanguage
} from "../../../../i18n/Language";

import type {
  summary
} from "../../../../lib/reportStore";

type Report = Awaited<
  ReturnType<typeof summary>
>;

type Table = (string | number)[][];

const titles = {
  income: "Income statement",

  balance: "Balance sheet",

  trial: "Trial balance",

  bank: "Bank movements",

  daily: "Daily movements",

  monthly: "Monthly movements",

  ledger: "Monthly journal"
};

type View = keyof typeof titles;

const header = [
  "Date",
  "Reference",
  "Debit",
  "Credit",
  "Amount"
];

function download(
  r: Report,
  v: View,
  table: Table
) {
  const rows = [
    [
      "StockAI-Pro",

      titles[v],

      r.month,

      "Year starts " + r.fy,

      "ZAR"
    ],

    ...table
  ];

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
    "StockAI-" +
    v +
    "-" +
    r.month +
    ".csv";

  a.click();

  setTimeout(
    () => URL.revokeObjectURL(a.href),
    1000
  );
}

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
    <p>
      Sign in as owner to view reports.
    </p>
  );
}

function Desk({
  user
}: {
  user: User;
}) {
  const { locale } = useLanguage();

  const money = (n: number) =>
    (n / 100).toLocaleString(
      locale,

      {
        style: "currency",
        currency: "ZAR"
      }
    );

  const [r, show] =
    useState<Report>();

  const [v, view] =
    useState<View>("income");

  const [busy, wait] =
    useState(false);

  const [error, tell] =
    useState("");

  const [start, setStart] =
    useState("");

  const [rows, setRows] =
    useState<Table>([]);

  const [cursor, setCursor] =
    useState("");

  const [offset, setOffset] =
    useState(0);

  async function get(
    params: Record<string, string>
  ) {
    const res = await fetch(
      "/api/admin/accounting/reports?" +
        new URLSearchParams(params),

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

    return data;
  }

  async function run(
    work: () => Promise<void>
  ) {
    wait(true);

    tell("");

    try {
      await work();
    } catch (e) {
      tell(
        e instanceof Error
          ? e.message
          : "Report unavailable"
      );
    } finally {
      wait(false);
    }
  }

  async function journal(
    report: Report,
    after: string,
    index: number,
    exportAll = false
  ) {
    const all: Table = [header];

    do {
      const data = await get({
        month: report.month,

        start,

        at: report.at,

        after
      });

      const end =
        index + data.rows.length;

      if (
        end > report.count ||
        (
          !data.next &&
          end !== report.count
        ) ||
        (
          data.next &&
          (
            !data.rows.length ||
            after === data.next
          )
        )
      ) {
        throw Error("Refresh report");
      }

      if (!exportAll) {
        setRows(data.rows);

        setOffset(index);

        setCursor(data.next);

        view("ledger");

        return;
      }

      all.push(...data.rows);

      after = data.next;

      index = end;
    } while (after);

    download(
      report,
      "ledger",
      all
    );
  }

  const table = r
    ? v === "ledger"
      ? [
          header,
          ...rows
        ]
      : r.tables[v]
    : [];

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
        StockAI-Pro · Management reports
      </h1>

      <form
        className="print:hidden"
        onChange={() => show(undefined)}
        onSubmit={e => {
          e.preventDefault();

          const f = new FormData(
            e.currentTarget
          );

          show(undefined);

          view("income");

          void run(
            async () =>
              show(
                await get({
                  month: String(
                    f.get("month")
                  ),

                  start
                })
              )
          );
        }}
      >
        <fieldset
          disabled={busy}
          className="
            flex
            flex-wrap
            items-end
            gap-5
          "
        >
          <label>
            Report month

            <input
              type="month"
              name="month"
              required
              className="
                block
                bg-slate-800
                p-2
              "
              defaultValue={
                new Date(
                  Date.now() + 7200000
                )
                  .toISOString()
                  .slice(0, 7)
              }
            />
          </label>

          <label>
            Year starts

            <select
              className="
                block
                bg-slate-800
                p-2
              "
              required
              value={start}
              onChange={e =>
                setStart(e.target.value)
              }
            >
              <option value="">
                Choose month
              </option>

              {Array.from(
                {
                  length: 12
                },

                (_, i) => (
                  <option
                    key={i}
                    value={i + 1}
                  >
                    {new Date(
                      2026,
                      i,
                      1
                    ).toLocaleString(
                      locale,

                      {
                        month: "long"
                      }
                    )}
                  </option>
                )
              )}
            </select>
          </label>

          <button
            className="
              rounded
              bg-cyan-800
              px-4
              py-2
            "
          >
            Run reports
          </button>
        </fieldset>
      </form>

      <p role="status">
        {busy ? "Loading…" : error}
      </p>

      {r && (
        <>
          <p>
            {r.month}

            {" · Year starts "}

            {r.fy}

            {" · "}

            {r.count} entries

            {" · ZAR"}
          </p>

          <p>
            Closed months reused {r.reused}

            {" · Newly summarised "}

            {r.built}
          </p>

          <p>
            Posted entries only.
            Open months can be incomplete.
            Daily and monthly tables show
            active periods only.
          </p>

          <section
            className="
              grid
              gap-3
              sm:grid-cols-3
            "
          >
            {[
              [
                "Revenue",
                r.revenue
              ],

              [
                "Result",
                r.result
              ],

              [
                "Bank movement",
                r.bank
              ]
            ].map(([k, n]) => (
              <div
                className="
                  rounded-xl
                  border
                  border-cyan-800
                  p-4
                "
                key={k}
              >
                {k}

                <div className="text-xl">
                  {money(Number(n))}
                </div>
              </div>
            ))}
          </section>

          <p>
            {r.change === null
              ? "Insufficient entries for comparison."
              : "Change versus previous month " +
                money(r.change)}

            {r.largest &&
              " · Largest expense " +
                r.largest.name +
                " " +
                money(r.largest.value)}
          </p>

          <fieldset
            disabled={busy}
            className="
              flex
              flex-wrap
              gap-4
              text-cyan-200
              print:hidden
            "
          >
            {(
              Object.keys(titles) as View[]
            ).map(k => (
              <button
                key={k}
                onClick={() =>
                  k === "ledger"
                    ? void run(
                        () =>
                          journal(r, "", 0)
                      )
                    : view(k)
                }
                className={
                  v === k
                    ? "underline"
                    : ""
                }
              >
                {titles[k]}
              </button>
            ))}
          </fieldset>

          <h2 className="text-xl">
            {titles[v]}
          </h2>

          {v === "trial" && (
            <p>
              Opening debits are positive.
              Opening credits are negative.
            </p>
          )}

          {!r.prior &&
            v === "income" && (
              <p>
                No previous month entries.
              </p>
            )}

          {v === "ledger" && (
            <p>
              Showing{" "}
              {rows.length
                ? offset + 1
                : 0}
              –
              {offset + rows.length}
              {" "}of {r.count}.
              Print covers this page.
              CSV includes the full month.
            </p>
          )}

          <div
            className="
              overflow-x-auto
              print:overflow-visible
            "
          >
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
                      key={x}
                      className="
                        p-2
                        text-left
                      "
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
                            break-words
                            p-2
                          "
                        >
                          {typeof x === "number"
                            ? money(x)
                            : x}
                        </td>
                      ))}
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>

          <fieldset
            disabled={busy}
            className="
              flex
              gap-6
              print:hidden
            "
          >
            {v === "ledger" &&
              cursor && (
                <button
                  onClick={() =>
                    void run(
                      () =>
                        journal(
                          r,

                          cursor,

                          offset + rows.length
                        )
                    )
                  }
                >
                  Next 250
                </button>
              )}

            <button
              onClick={() =>
                v === "ledger"
                  ? void run(
                      () =>
                        journal(
                          r,
                          "",
                          0,
                          true
                        )
                    )
                  : download(
                      r,
                      v,
                      table
                    )
              }
            >
              Export CSV
            </button>

            <button
              onClick={() =>
                window.print()
              }
            >
              Print or save PDF
            </button>
          </fieldset>
        </>
      )}
    </main>
  );
}
