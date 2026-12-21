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
} from "@/lib/clientAuth";

type Row = {
  label: string;
  count: number;
};

type Week = {
  count: number;
  missing: number;
  clarify: number;
  refused: number;
  other: number;
  questions: Row[];
  categories: Row[];
};

type Report = {
  from: string;
  to: string;
  previousFrom: string;
  previousTo: string;
  recorded: number;
  current: Week;
  previous: Week;
};

function Ranking({
  title,
  rows
}: {
  title: string;
  rows: Row[];
}) {
  return (
    <section className="glass-panel space-y-3 p-5">
      <h2 className="text-xl text-cyan-200">
        {title}
      </h2>

      {!rows.length && (
        <p>
          No classified questions recorded.
        </p>
      )}

      <ol className="list-decimal space-y-2 pl-5">
        {rows.map(r => (
          <li key={r.label}>
            {r.label}

            <strong>
              {" "}· {r.count}
            </strong>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Dashboard({
  user
}: {
  user: User;
}) {
  const [mode, select] =
    useState("test");

  const [report, show] =
    useState<Report | null>(null);

  const [busy, lock] =
    useState(false);

  const [notice, say] =
    useState("");

  async function load() {
    if (busy) {
      return;
    }

    lock(true);
    show(null);
    say("");

    try {
      const res = await fetch(
        "/api/admin/preview-insights?mode=" +
          mode,

        {
          cache: "no-store",

          headers: {
            Authorization:
              "Bearer " +
              await user.getIdToken()
          }
        }
      );

      if (res.status === 403) {
        return say(
          "StockAI-Pro owner access required."
        );
      }

      if (!res.ok) {
        throw Error();
      }

      const data = await res.json();

      if (data.mode !== mode) {
        throw Error();
      }

      show(data);

    } catch {
      say(
        "Unable to load the report. Please retry."
      );

    } finally {
      lock(false);
    }
  }

  const r = report;

  return (
    <>
      <fieldset
        disabled={busy}
        className="flex flex-wrap gap-4"
      >
        <label>
          Environment{" "}

          <select
            className="rounded bg-slate-900 p-2"
            value={mode}
            onChange={e => {
              select(e.target.value);
              show(null);
              say("");
            }}
          >
            <option value="test">
              Test
            </option>

            <option value="live">
              Live account
            </option>
          </select>
        </label>

        <button
          className="rounded border border-cyan-400 px-4 py-2"
          onClick={load}
        >
          Load report
        </button>
      </fieldset>

      <p role="status">
        {busy ? "Loading…" : notice}
      </p>

      {r && (
        <>
          <p>
            {r.recorded} of 14 completed days
            have records. Missing days may
            predate tracking.
          </p>

          <section className="glass-panel space-y-3 p-5">
            <h2 className="text-xl text-cyan-200">
              Assistant responses · SAST
            </h2>

            {[
              r.current,
              r.previous
            ].map((w, i) => (
              <div key={i}>
                <h3>
                  {i
                    ? r.previousFrom
                    : r.from}

                  {" "}to{" "}

                  {i
                    ? r.previousTo
                    : r.to}
                </h3>

                <p>
                  {w.count} questions

                  {" "}· {w.missing} unconfirmed

                  {w.count > 0 && (
                    " (" +

                    (
                      100 *
                      w.missing /
                      w.count
                    ).toFixed(1) +

                    "%)"
                  )}

                  {" "}· {w.clarify} clarification requests

                  {" "}· {w.refused} refusals
                </p>
              </div>
            ))}
          </section>

          <p>
            Latest completed seven days ·{" "}
            {r.current.other} unclassified questions.
            English keyword matching assigns one
            main topic. Labels summarise requests.
            Response counts track standard messages
            and cannot verify answer accuracy.
          </p>

          <div className="grid gap-4 md:grid-cols-2">
            <Ranking
              title="Top 10 question topics"
              rows={r.current.questions}
            />

            <Ranking
              title="Top 10 information categories"
              rows={r.current.categories}
            />
          </div>
        </>
      )}
    </>
  );
}

export default function Page() {
  const [user, set] =
    useState<User | null>();

  useEffect(() => {
    const auth = clientAuth();

    if (!auth) {
      set(null);
      return;
    }

    return onAuthStateChanged(
      auth,
      set,
      () => set(null)
    );
  }, []);

  return (
    <main className="mx-auto max-w-6xl space-y-5 p-6 text-white">
      <h1 className="text-3xl">
        Website assistant insights
      </h1>

      <p>
        Combined opt-in counts from eligible
        Website previews only. Today is excluded.
      </p>

      {user === undefined
        ? "Checking sign-in…"

        : user
          ? (
              <Dashboard
                key={user.uid}
                user={user}
              />
            )

          : "Sign in with your owner account."}
    </main>
  );
}
