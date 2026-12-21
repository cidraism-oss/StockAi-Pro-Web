"use client";

import Link from "next/link";

import {
  useEffect,
  useState
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import { clientAuth } from "@/lib/clientAuth";

type Project = {
  job: string;
  title: string;
  test: boolean;
};

type Row = {
  id: string;
  at: number;
  until: number;
  question: string;
  answer: string;
};

type HistoryPage = {
  job: string;
  days: number;
  revision: number;
  rows: Row[];

  next: {
    id: string;
    until: number;
  } | null;
};

const button =
  "rounded-lg border border-cyan-400 px-4 py-2 text-cyan-100 disabled:opacity-50";

const date = (n: number) =>
  new Date(n).toLocaleString("en-ZA", {
    timeZone: "Africa/Johannesburg"
  });

function Dashboard({
  user
}: {
  user: User;
}) {
  const [projects, list] =
    useState<Project[]>([]);

  const [next, cursor] =
    useState("");

  const [job, select] =
    useState("");

  const [page, show] =
    useState<HistoryPage | null>(null);

  const [busy, lock] =
    useState(false);

  const [notice, say] =
    useState("");

  const [now, tick] =
    useState(Date.now);

  useEffect(() => {
    const timer = setInterval(
      () => tick(Date.now()),
      1000
    );

    return () => clearInterval(timer);
  }, []);

  async function load(
    action:
      | "projects"
      | "list"
      | "more"
      | "save"
      | "delete",

    value = ""
  ) {
    if (
      busy ||
      (action !== "projects" && !job)
    ) {
      return;
    }

    if (
      action === "delete" &&
      !window.confirm(
        "Permanently delete this question and answer?"
      )
    ) {
      return;
    }

    lock(true);
    say("");
    show(null);

    let done = "";

    try {
      const headers = {
        Authorization:
          "Bearer " + await user.getIdToken(),

        "Content-Type": "application/json"
      };

      if (action === "projects") {
        const res = await fetch(
          "/api/portal/website-projects?after=" +
            encodeURIComponent(value),

          {
            headers,
            cache: "no-store"
          }
        );

        if (!res.ok)
          throw Error();

        const data = await res.json();

        list(data.projects);
        cursor(data.next);
        select(data.projects[0]?.job ?? "");

        if (!data.projects.length) {
          say(
            "No eligible Websites on this page."
          );
        }

        return;
      }

      const post = (body: object) =>
        fetch("/api/portal/conversations", {
          method: "POST",

          headers,

          cache: "no-store",

          body: JSON.stringify({
            job,
            ...body
          })
        });

      if (
        action === "save" ||
        action === "delete"
      ) {
        const res = await post(
          action === "save"
            ? {
                action,
                revision: page?.revision,
                days: Number(value)
              }
            : {
                action,
                id: value
              }
        );

        if (res.status === 409) {
          return say(
            "Settings conflict. Refresh history before trying again."
          );
        }

        if (!res.ok)
          throw Error();

        done = action === "save"
          ? "Preference saved. "
          : "Exchange deleted. ";
      }

      const res = await post({
        action: "list",

        after: action === "more"
          ? page?.next
          : undefined
      });

      if (!res.ok)
        throw Error();

      const data: HistoryPage =
        await res.json();

      if (data.job !== job)
        throw Error();

      tick(Date.now());
      show(data);
      say(done);

    } catch {
      say(
        done +
        "Request failed. Refresh before retrying."
      );

    } finally {
      lock(false);
    }
  }

  const rows =
    page?.rows.filter(
      r => r.until > now
    ) ?? [];

  return (
    <fieldset
      disabled={busy}
      className="min-w-0 space-y-4"
    >
      <button
        className={button}
        onClick={() => load("projects")}
      >
        Load Websites
      </button>

      {next && (
        <button
          className={button}
          onClick={() => load("projects", next)}
        >
          Next Websites
        </button>
      )}

      {job && (
        <>
          <select
            className="w-full rounded-lg bg-slate-900 p-3"
            aria-label="Website"
            value={job}
            onChange={e => {
              select(e.target.value);
              show(null);
              say("");
            }}
          >
            {projects.map(p => (
              <option
                key={p.job}
                value={p.job}
              >
                {p.title} · {p.test
                  ? "Test"
                  : "Live account"} · {p.job}
              </option>
            ))}
          </select>

          <button
            className={button}
            onClick={() => load("list")}
          >
            Refresh history
          </button>
        </>
      )}

      <p role="status">
        {busy ? "Working…" : notice}
      </p>

      {page && (
        <>
          <h2 className="text-xl">
            Retention for new exchanges
          </h2>

          <div className="flex flex-wrap gap-3">
            {[0, 7, 30, 90].map(n => (
              <button
                key={n}
                className={button}
                disabled={page.days === n}
                onClick={() =>
                  load("save", String(n))
                }
              >
                {n ? n + " days" : "Off"}

                {page.days === n
                  ? " · current"
                  : ""}
              </button>
            ))}
          </div>

          <p>
            Existing records keep their expiry date.
            Latest expiry first.
            All times in SAST.
          </p>

          {!rows.length && (
            <p>
              No active exchanges on this page.
            </p>
          )}

          {rows.map(r => (
            <article
              key={r.id}
              className="glass-panel space-y-3 break-words p-5"
            >
              <p>
                {date(r.at)} · Expires {date(r.until)}
              </p>

              <h3 className="font-semibold text-cyan-200">
                {r.question}
              </h3>

              <p className="whitespace-pre-wrap">
                {r.answer}
              </p>

              <button
                className={button}
                onClick={() =>
                  load("delete", r.id)
                }
              >
                Delete exchange
              </button>
            </article>
          ))}

          {page.next && (
            <button
              className={button}
              onClick={() => load("more")}
            >
              Next page
            </button>
          )}
        </>
      )}
    </fieldset>
  );
}

export default function Page() {
  const [user, set] =
    useState<User | null>();

  const [error, fail] =
    useState("");

  useEffect(() => {
    const auth = clientAuth();

    if (!auth) {
      fail("Sign-in is not configured.");
      return;
    }

    return onAuthStateChanged(
      auth,
      set,
      () => fail("Unable to verify sign-in.")
    );
  }, []);

  return (
    <main className="mx-auto max-w-5xl space-y-5 p-6 text-white">
      <h1 className="text-3xl">
        Private preview conversations
      </h1>

      <p>
        Only preview exchanges shared with permission
        appear here. Feedback is managed separately.
      </p>

      {error || (
        user === undefined
          ? "Checking sign-in…"
          : user
            ? (
                <Dashboard
                  key={user.uid}
                  user={user}
                />
              )
            : (
                <Link href="/signin">
                  Sign in
                </Link>
              )
      )}
    </main>
  );
}
