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
  chart,
  answer,
  type analyse,
  type Entry
} from "../../../../lib/finance";

type Report = {
  month: string;
  now: ReturnType<typeof analyse>;
  prior: ReturnType<typeof analyse>;
  rows: Entry[];
};

const money = (n: number) =>
  (n / 100).toLocaleString("en-ZA", {
    style: "currency",
    currency: "ZAR"
  });

const url =
  "/api/admin/accounting/journal";

const box =
  "rounded-xl border border-cyan-900 bg-slate-950 p-5 space-y-4";

const input =
  "rounded bg-slate-800 p-2";

export default function Page() {
  const [user, setUser] =
    useState<User | null>(null);

  useEffect(() => {
    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,
        setUser
      );
    }
  }, []);

  return user ? (
    <Desk
      key={user.uid}
      user={user}
    />
  ) : (
    <p className="p-6">
      Sign in as the owner to open the journal.
    </p>
  );
}

function Desk({
  user
}: {
  user: User;
}) {
  const [month, setMonth] = useState(
    new Date(Date.now() + 7200000)
      .toISOString()
      .slice(0, 7)
  );

  const [report, setReport] =
    useState<Report>();

  const [busy, setBusy] =
    useState(false);

  const [message, setMessage] =
    useState("");

  const [question, ask] =
    useState("Largest cost");

  useEffect(
    () => () =>
      window.speechSynthesis?.cancel(),
    []
  );

  async function run(
    form?: HTMLFormElement
  ) {
    const dataEntry = form
      ? Object.fromEntries(
          new FormData(form)
        )
      : null;

    setBusy(true);

    setReport(undefined);

    window.speechSynthesis?.cancel();

    let note = "";

    try {
      const headers = {
        Authorization:
          "Bearer " +
          await user.getIdToken(),

        "Content-Type":
          "application/json"
      };

      if (form && dataEntry) {
        const data = dataEntry;

        if (
          !String(data.date).startsWith(
            month + "-"
          )
        ) {
          throw Error(
            "Choose a date within the selected month"
          );
        }

        if (
          !window.confirm(
            "Post " +
              data.ref +
              " for R" +
              data.amount +
              " on " +
              data.date +
              "? Debit " +
              data.debit +
              ", credit " +
              data.credit
          )
        ) {
          return;
        }

        const post = await fetch(url, {
          method: "POST",
          headers,
          body: JSON.stringify(data)
        });

        const result = await post.json();

        if (!post.ok) {
          throw Error(result.error);
        }

        note =
          result.result === "repeat"
            ? "Already recorded. "
            : "Posted. ";

        form.reset();
      }

      const res = await fetch(
        url + "?month=" + month,
        {
          headers,
          cache: "no-store"
        }
      );

      const data = await res.json();

      if (!res.ok) {
        throw Error(data.error);
      }

      setReport(data);

      setMessage(note);
    } catch (e) {
      setMessage(
        note +
          (e instanceof Error
            ? e.message
            : "Check journal before retrying")
      );
    } finally {
      setBusy(false);
    }
  }

  const s = report?.now;

  const reply = report
    ? answer(
        question,
        report.now,
        report.prior,
        money
      )
    : "";

  return (
    <main
      className="
        mx-auto
        max-w-5xl
        space-y-5
        p-6
        text-white
      "
    >
      <h1 className="text-3xl text-cyan-200">
        Financial intelligence
      </h1>

      <p>
        Manual journal only · ZAR · Results
        depend on complete entries.
      </p>

      <fieldset
        disabled={busy}
        className="flex flex-wrap gap-4"
      >
        <input
          className={input}
          type="month"
          aria-label="Report month"
          value={month}
          onChange={e => {
            setMonth(e.target.value);

            setReport(undefined);

            setMessage("");

            window.speechSynthesis?.cancel();
          }}
        />

        <button onClick={() => run()}>
          Load report
        </button>
      </fieldset>

      <p role="status">
        {busy ? "Working…" : message}
      </p>

      {report && s && (
        <>
          <section className={box}>
            <h2>
              {report.month} · {s.count} entries
            </h2>

            {s.count > 0 && (
              <>
                <p>
                  Revenue {money(s.income)}
                  {" · "}
                  Expenses {money(s.expenses)}
                </p>

                <p>
                  Result {money(s.profit)}
                  {" · "}
                  Net bank movement {money(s.bank)}
                </p>

                {s.profit < 0 && (
                  <p className="text-amber-300">
                    Recorded expenses exceed revenue.
                  </p>
                )}

                {s.bank < 0 && (
                  <p className="text-amber-300">
                    Bank outflows exceed deposits.
                  </p>
                )}

                <input
                  className={input + " w-full"}
                  value={question}
                  aria-label="Ask about this month"
                  onChange={e =>
                    ask(e.target.value)
                  }
                />

                <div
                  className="
                    flex
                    flex-wrap
                    gap-4
                    text-cyan-200
                  "
                >
                  {[
                    "Profit",
                    "Revenue",
                    "Expenses",
                    "Largest cost",
                    "Bank",
                    "Compare"
                  ].map(q => (
                    <button
                      key={q}
                      onClick={() => ask(q)}
                    >
                      {q}
                    </button>
                  ))}
                </div>

                <p>{reply}</p>

                <button
                  onClick={() => {
                    if (!window.speechSynthesis) {
                      return setMessage(
                        "Speech unavailable"
                      );
                    }

                    window.speechSynthesis.cancel();

                    const voice =
                      new SpeechSynthesisUtterance(
                        reply
                      );

                    voice.lang = "en-ZA";

                    window.speechSynthesis.speak(
                      voice
                    );
                  }}
                >
                  Read answer aloud
                </button>
              </>
            )}
          </section>

          <form
            onSubmit={e => {
              e.preventDefault();

              void run(e.currentTarget);
            }}
          >
            <fieldset
              disabled={busy}
              className={box}
            >
              <legend>
                New journal entry · permanent
              </legend>

              <div className="flex flex-wrap gap-3">
                <input
                  name="ref"
                  className={input}
                  placeholder="Unique reference"
                  required
                  pattern="[A-Z0-9][A-Z0-9_\-]{0,63}"
                />

                <input
                  name="date"
                  type="date"
                  required
                  className={input}
                />

                <input
                  name="amount"
                  placeholder="Amount in rand"
                  className={input}
                  required
                />

                {["debit", "credit"].map(k => (
                  <label key={k}>
                    {k}{" "}

                    <select
                      required
                      name={k}
                      className={input}
                    >
                      <option value="">
                        Choose account
                      </option>

                      {Object.entries(chart).map(
                        ([a, t]) => (
                          <option
                            key={a}
                            value={a}
                          >
                            {a} · {t}
                          </option>
                        )
                      )}
                    </select>
                  </label>
                ))}
              </div>

              <button className="text-cyan-200">
                Review and post
              </button>
            </fieldset>
          </form>

          <details className={box}>
            <summary>
              Journal history
            </summary>

            {report.rows.map(r => (
              <p key={r.ref}>
                {r.date}
                {" · "}
                {r.ref}
                {" · "}
                Debit {r.debit}
                {" · "}
                Credit {r.credit}
                {" · "}
                {money(r.cents)}
              </p>
            ))}
          </details>
        </>
      )}
    </main>
  );
}
