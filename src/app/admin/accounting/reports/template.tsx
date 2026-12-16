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
  pdfLines,
  parseLines
} from "../../../../lib/statementPdf";

import type {
  reconcile
} from "../../../../lib/bankReview";

type Review =
  ReturnType<typeof reconcile>;

type Saved = {
  at: number;

  month: string;

  balanced: boolean;

  rows: number;

  totals: Review["totals"];
};

const money = (v: number) =>
  (v / 100).toLocaleString(
    "en-ZA",

    {
      style: "currency",
      currency: "ZAR"
    }
  );

const box =
  "block w-full rounded bg-slate-800 p-2";

export default function Template({
  children
}: {
  children: React.ReactNode;
}) {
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

  return (
    <>
      {user && (
        <Bank
          key={user.uid}
          user={user}
        />
      )}

      {children}
    </>
  );
}

function Bank({
  user
}: {
  user: User;
}) {
  const [r, show] =
    useState<Review>();

  const [token, setToken] =
    useState("");

  const [history, list] =
    useState<Saved[]>([]);

  const [msg, tell] =
    useState("");

  const [busy, wait] =
    useState(false);

  const [csv, edit] =
    useState("");

  const [skipped, skip] =
    useState<string[]>([]);

  const [checked, check] =
    useState(false);

  function reset() {
    show(undefined);

    setToken("");

    tell("");

    check(false);
  }

  async function run(
    form: HTMLFormElement,
    action: string
  ) {
    const f = new FormData(form);

    wait(true);

    tell("");

    try {
      if (action === "read") {
        reset();

        edit("");

        skip([]);

        const file = f.get("file");

        if (
          !(file instanceof File) ||
          !file.size
        ) {
          throw Error("Choose a file");
        }

        if (/\.pdf$/i.test(file.name)) {
          const lines = await pdfLines(
            file
          );

          const result = parseLines(
            lines,
            f.has("balance")
          );

          skip(result.skipped);

          edit(result.csv);
        } else if (
          /\.csv$/i.test(file.name) &&
          file.size <= 250000
        ) {
          edit(await file.text());
        } else {
          throw Error(
            "Choose PDF up to 8 MB or CSV up to 250 KB"
          );
        }

        return;
      }

      if (
        action !== "history" &&
        (
          !checked ||
          csv.trim().split("\n").length < 2
        )
      ) {
        throw Error(
          "Review and confirm at least one transaction first"
        );
      }

      const res = await fetch(
        "/api/admin/accounting/bank",

        {
          method: "POST",

          headers: {
            Authorization:
              "Bearer " +
              await user.getIdToken(),

            "Content-Type":
              "application/json"
          },

          body: JSON.stringify(
            action === "history"
              ? {
                  action
                }
              : {
                  action,

                  csv,

                  token,

                  month:
                    f.get("month"),

                  opening:
                    f.get("opening"),

                  closing:
                    f.get("closing")
                }
          )
        }
      );

      const data = await res.json();

      if (!res.ok) {
        throw Error(data.error);
      }

      if (action === "history") {
        list(data.history);

        tell(
          data.history.length
            ? "Recent reviews"
            : "No saved reviews"
        );
      } else {
        show(data.review);

        setToken(data.token);

        if (data.saved) {
          list([]);

          tell(
            data.repeat
              ? "Already saved."
              : "Review summary saved."
          );
        }
      }
    } catch (e) {
      reset();

      tell(
        e instanceof Error
          ? e.message
          : "Review failed"
      );
    } finally {
      wait(false);
    }
  }

  return (
    <details
      className="
        mx-auto
        max-w-6xl
        space-y-4
        p-6
        text-white
        print:hidden
      "
    >
      <summary
        className="
          cursor-pointer
          text-cyan-200
        "
      >
        Bank reconciliation · PDF or CSV · ZAR
      </summary>

      <p>
        One month and one Bank account.
        PDFs stay in the browser.
        Only reviewed rows and balances are
        sent for matching.
        Saving keeps a summary and fingerprints.
      </p>

      <form
        onSubmit={e => {
          e.preventDefault();

          const b = (
            e.nativeEvent as SubmitEvent
          ).submitter as HTMLButtonElement | null;

          if (b) {
            void run(
              e.currentTarget,
              b.value
            );
          }
        }}
      >
        <fieldset
          disabled={busy}
          className="space-y-4"
        >
          <div
            className="
              grid
              gap-3
              sm:grid-cols-2
            "
            onChange={reset}
          >
            <label>
              Month

              <input
                name="month"
                type="month"
                className={box}
              />
            </label>

            <label>
              Statement

              <input
                name="file"
                type="file"
                accept=".csv,.pdf"
                className={box}
                onChange={() => {
                  edit("");

                  skip([]);
                }}
              />
            </label>

            <label>
              Opening balance

              <input
                name="opening"
                className={box}
              />
            </label>

            <label>
              Closing balance

              <input
                name="closing"
                className={box}
              />
            </label>

            <label>
              <input
                type="checkbox"
                name="balance"
                onChange={() => {
                  edit("");

                  skip([]);
                }}
              />

              {" "}PDF has a running balance
              after each amount
            </label>

            <button value="read">
              Read file locally
            </button>
          </div>

          {csv && (
            <>
              <p>
                Check every row against your
                statement. Add omitted transactions.
                Use date,reference,amount with
                YYYY-MM-DD and signed decimal rand.
                Withdrawals must be negative.
                No quotes or commas within fields.
              </p>

              <details>
                <summary>
                  {skipped.length} PDF lines excluded
                  {" · "}
                  inspect before confirming
                </summary>

                <pre
                  className="
                    max-h-60
                    overflow-auto
                    whitespace-pre-wrap
                  "
                >
                  {skipped.join("\n")}
                </pre>
              </details>

              <textarea
                aria-label="Review transactions"
                className={box}
                rows={10}
                value={csv}
                onChange={e => {
                  reset();

                  edit(e.target.value);
                }}
              />

              <label>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={e =>
                    check(e.target.checked)
                  }
                />

                {" "}I verified dates, references,
                signs, amounts and completeness.
              </label>

              <button
                className="block"
                value="preview"
                disabled={!checked}
              >
                Compare statement
              </button>

              {token && (
                <button
                  value="save"
                  disabled={!checked}
                >
                  Save review summary
                </button>
              )}
            </>
          )}

          <button
            className="block"
            value="history"
          >
            Latest 30 reviews
          </button>
        </fieldset>
      </form>

      <p role="status">
        {busy ? "Checking…" : msg}
      </p>

      {r && (
        <>
          <h3>
            {r.balanced
              ? "All submitted rows and balances match"
              : "Review required"}
          </h3>

          <p>
            Opening{" "}
            {money(r.totals.opening)}

            {" · Book "}

            {money(r.totals.bookOpen)}

            {" · Difference "}

            {money(r.totals.openingGap)}
          </p>

          <p>
            Calculated close{" "}
            {money(r.totals.calculated)}

            {" · Statement "}

            {money(r.totals.closing)}

            {" · Discrepancy "}

            {money(r.totals.statementGap)}
          </p>

          <p>
            Book close{" "}
            {money(r.totals.bookClose)}

            {" · Closing gap "}

            {money(r.totals.closingGap)}
          </p>

          <p>
            {r.issues} statement issues

            {" · "}

            {r.outstanding.length}
            {" "}unmatched or ambiguous book rows
          </p>

          <div
            className="
              max-h-80
              overflow-auto
            "
          >
            {r.checks.map(
              (x, i) => (
                <p
                  key={i}
                  className="
                    break-all
                    border-b
                    py-2
                  "
                >
                  {x.date}

                  {" · "}

                  {x.ref}

                  {" · "}

                  {money(x.value)}

                  {" · "}

                  {x.status}

                  {" "}

                  {x.bookRef}
                </p>
              )
            )}

            {r.outstanding.map(
              x => (
                <p
                  key={x.ref}
                  className="
                    break-all
                    text-amber-200
                  "
                >
                  Book

                  {" · "}

                  {x.date}

                  {" · "}

                  {x.ref}

                  {" · "}

                  {money(x.value)}
                </p>
              )
            )}
          </div>
        </>
      )}

      {history.map(
        (x, i) => (
          <p key={i}>
            {new Date(
              x.at
            ).toLocaleString(
              "en-ZA",

              {
                timeZone:
                  "Africa/Johannesburg"
              }
            )}

            {" · "}

            {x.month}

            {" · "}

            {x.rows} rows

            {" · "}

            {x.balanced
              ? "Matched"
              : "Review required"}

            {" · Closing gap "}

            {money(
              x.totals.closingGap
            )}
          </p>
        )
      )}
    </details>
  );
}
