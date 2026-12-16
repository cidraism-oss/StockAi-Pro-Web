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
  reports
} from "../../../../lib/financialReports";

type Report = ReturnType<typeof reports>;

const titles = {
  income: "Income statement",
  balance: "Balance sheet",
  trial: "Trial balance",
  bank: "Bank movements",
  ledger: "Monthly journal"
};

type View = keyof typeof titles;

function download(
  r: Report,
  v: View
) {
  const rows = [
    [
      "StockAI-Pro",
      titles[v],
      r.month,
      "Year starts " + r.fy,
      "ZAR"
    ],

    ...r.tables[v]
  ];

  const text = rows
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
        text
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

  async function load(
    form: HTMLFormElement
  ) {
    const f = new FormData(form);

    const q = new URLSearchParams({
      month: String(
        f.get("month")
      ),

      start: String(
        f.get("start")
      )
    });

    wait(true);

    show(undefined);

    tell("");

    try {
      const res = await fetch(
        "/api/admin/accounting/reports?" + q,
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
          : "Report unavailable"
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
        StockAI-Pro · Management reports
      </h1>

      <form
        className="print:hidden"
        onChange={() => show(undefined)}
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
            Financial year starts

            <select
              className="
                block
                bg-slate-800
                p-2
              "
              required
              name="start"
              defaultValue=""
            >
              <option value="">
                Select month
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
            {busy
              ? "Loading…"
              : "Run reports"}
          </button>
        </fieldset>
      </form>

      {error && (
        <p role="alert">
          {error}
        </p>
      )}

      {r && (
        <>
          <p>
            {r.month}
            {" · "}
            Year starts {r.fy}
            {" · "}
            {r.count} journal entries
            {" · "}
            ZAR
          </p>

          <p>
            Recorded entries only.
            Opening balances are derived from
            earlier entries. Unposted obligations
            are excluded. An open month may be
            incomplete.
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
              ? "Insufficient entries to compare both months."
              : "Change in result versus previous month " +
                money(r.change)}

            {r.largest &&
              " · Largest expense " +
                r.largest.name +
                " " +
                money(r.largest.value)}
          </p>

          <nav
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
                onClick={() => view(k)}
                className={
                  v === k
                    ? "underline"
                    : ""
                }
              >
                {titles[k]}
              </button>
            ))}
          </nav>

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
                No prior month entries.
                Prior zeros indicate missing
                activity.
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
                  {r.tables[v][0].map(x => (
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
                {r.tables[v]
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

          <div
            className="
              flex
              gap-6
              print:hidden
            "
          >
            <button
              onClick={() => download(r, v)}
            >
              Export CSV
            </button>

            <button
              onClick={() => window.print()}
            >
              Print or save PDF
            </button>
          </div>
        </>
      )}
    </main>
  );
}
