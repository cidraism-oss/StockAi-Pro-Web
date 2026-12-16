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
  reconcile
} from "../../../../lib/bankReview";

type Review = ReturnType<typeof reconcile>;

type Saved = {
  at: number;

  month: string;

  balanced: boolean;

  rows: number;

  issues: number;

  unmatched: number;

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

  function reset() {
    show(undefined);

    setToken("");

    tell("");
  }

  async function run(
    form: HTMLFormElement,
    action: string
  ) {
    const f = new FormData(form);

    const file = f.get("csv");

    wait(true);

    tell("");

    try {
      let csv = "";

      if (action !== "history") {
        if (
          !(file instanceof File) ||
          !file.size ||
          file.size > 250000
        ) {
          throw Error(
            "Select a CSV file up to 250 KB"
          );
        }

        csv = await file.text();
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

          body: JSON.stringify({
            action,

            csv,

            token,

            month:
              f.get("month"),

            opening:
              f.get("opening"),

            closing:
              f.get("closing")
          })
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
            ? "Recent saved reviews"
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
        Bank reconciliation · ZAR
      </summary>

      <p>
        Single Bank account.
        Use one full month and the header
        date,reference,amount.
        Use YYYY-MM-DD, simple references
        without commas or quotes, positive
        deposits and negative withdrawals.
        No thousands separators.
        Maximum 2,000 rows.
      </p>

      <p>
        Only upload the three columns.
        The server compares them with
        the journal. Saving retains a
        summary and fingerprints.
        No journal changes.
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
        onChange={reset}
      >
        <fieldset
          disabled={busy}
          className="
            grid
            gap-4
            sm:grid-cols-2
          "
        >
          <label>
            Statement month

            <input
              name="month"
              type="month"
              className={box}
            />
          </label>

          <label>
            CSV file

            <input
              name="csv"
              type="file"
              accept=".csv"
              className={box}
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

          <button value="preview">
            Compare statement
          </button>

          <button value="history">
            Latest 30 reviews
          </button>

          {token && (
            <button value="save">
              Save review summary
            </button>
          )}
        </fieldset>
      </form>

      <p role="status">
        {busy
          ? "Checking…"
          : msg}
      </p>

      {r && (
        <>
          <h3>
            {r.balanced
              ? "All rows and balances match"
              : "Review required"}
          </h3>

          <p>
            Statement opening{" "}
            {money(r.totals.opening)}

            {" · "}

            Book opening{" "}
            {money(r.totals.bookOpen)}

            {" · Difference "}

            {money(r.totals.openingGap)}
          </p>

          <p>
            Calculated close{" "}
            {money(r.totals.calculated)}

            {" · "}

            Statement close{" "}
            {money(r.totals.closing)}

            {" · Statement discrepancy "}

            {money(r.totals.statementGap)}
          </p>

          <p>
            Book close{" "}
            {money(r.totals.bookClose)}

            {" · Statement less book "}

            {money(r.totals.closingGap)}
          </p>

          <p>
            {r.issues} statement rows
            to review

            {" · "}

            {r.outstanding.length}
            {" "}unmatched or ambiguous
            book rows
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
                  className="
                    break-all
                    border-b
                    py-2
                  "
                  key={i}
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
