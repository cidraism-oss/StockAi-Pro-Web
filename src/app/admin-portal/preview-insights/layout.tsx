"use client";

import Link from "next/link";

import {
  useEffect,
  useState,
  type ReactNode
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

type Report = {
  mode: string;

  at: number;

  packages: number;

  repaired: number;

  queue: {
    label: string;
    count: number;
  }[];

  sectors: {
    title: string;
    total: number;
    repaired: number;
    coverage: number | null;
  }[];

  priorities: {
    team: string;
    paused: boolean;
    checked: number;
    issue: string;
    tip: string;
    count: number;
  }[];
};

function Operations({
  user
}: {
  user: User;
}) {
  const [report, show] =
    useState<Report | null>(null);

  const [busy, lock] =
    useState(false);

  const [notice, say] =
    useState("");

  async function load(
    mode: "test" | "live"
  ) {
    if (busy) {
      return;
    }

    lock(true);

    show(null);

    say("");

    try {
      const res = await fetch(
        "/api/admin/website-operations?mode=" +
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
          "Owner access required."
        );
      }

      if (!res.ok) {
        throw Error();
      }

      const data: Report =
        await res.json();

      if (data.mode !== mode) {
        throw Error();
      }

      show(data);

    } catch {
      say(
        "Could not load Website operations. Please try again."
      );

    } finally {
      lock(false);
    }
  }

  const r = report;

  return (
    <section className="mx-auto max-w-6xl space-y-5 p-6 text-white">
      <h2 className="text-2xl">
        Website builds and CORE learning
      </h2>

      <p>
        This report has its own environment
        selection and covers all recorded dates.
      </p>

      <fieldset
        disabled={busy}
        className="flex flex-wrap gap-3"
      >
        <button
          className="rounded border border-cyan-400 px-4 py-2"
          onClick={() => load("test")}
        >
          Load test builds
        </button>

        <button
          className="rounded border border-cyan-400 px-4 py-2"
          onClick={() => load("live")}
        >
          Load live account builds
        </button>
      </fieldset>

      <p role="status">
        {busy
          ? "Loading Website operations…"
          : notice}
      </p>

      {r && (
        <>
          <h3 className="text-xl text-cyan-200">
            {r.mode === "live"
              ? "Live accounts"
              : "Test accounts"}

            {" "}·{" "}

            {new Date(r.at).toLocaleString(
              "en-ZA",

              {
                timeZone:
                  "Africa/Johannesburg"
              }
            )}

            {" "}SAST
          </h3>

          <p>
            Current status of Website demo jobs
            across accounts. Completed demos may
            still await publication.
          </p>

          <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {r.queue.map(q => (
              <div
                key={q.label}
                className="glass-panel p-4"
              >
                <dt className="capitalize">
                  {q.label}
                </dt>

                <dd className="text-2xl text-cyan-200">
                  {q.count}
                </dd>
              </div>
            ))}
          </dl>

          <Link
            className="text-cyan-200 underline"
            href="/admin-portal/recovery"
          >
            Open build recovery
          </Link>

          <h3 className="text-xl">
            Sector learning evidence
          </h3>

          <p>
            {r.packages} eligible packages recorded

            {" "}·{" "}

            {r.repaired} required repairs.
            Coverage measures the share of
            catalogue modules seen in each sector.
          </p>

          <div className="grid gap-3 md:grid-cols-2">
            {r.sectors.map(s => (
              <article
                className="glass-panel p-4"
                key={s.title}
              >
                <h4 className="text-cyan-200">
                  {s.title}
                </h4>

                {s.coverage === null
                  ? (
                      <p>
                        No eligible sample yet.
                      </p>
                    )

                  : (
                      <p>
                        {s.coverage}% coverage

                        {" "}·{" "}

                        {s.total} packages

                        {" "}·{" "}

                        {s.repaired} repaired
                      </p>
                    )}
              </article>
            ))}
          </div>

          <h3 className="text-xl">
            Top 10 specialist repair patterns
          </h3>

          <p>
            Ranked by affected packages within
            each team. A package can teach
            several teams. These issues were
            recorded during repairs on verified
            packages.
          </p>

          {!r.priorities.length && (
            <p>
              No recognised repair patterns
              recorded.
            </p>
          )}

          <ol className="space-y-3">
            {r.priorities.map(p => (
              <li
                className="glass-panel p-4"
                key={p.team + p.issue}
              >
                <strong className="text-cyan-200">
                  {p.team}

                  {" "}·{" "}

                  {p.issue}

                  {p.paused
                    ? " · paused"
                    : ""}
                </strong>

                <p>
                  {p.count} of {p.checked}
                  {" "}team packages

                  {" "}·{" "}

                  {p.tip}
                </p>
              </li>
            ))}
          </ol>

          <Link
            className="text-cyan-200 underline"
            href="/admin-portal/core-learning"
          >
            Review specialist controls and
            sector details
          </Link>
        </>
      )}
    </section>
  );
}

export default function Layout({
  children
}: {
  children: ReactNode;
}) {
  const [user, set] =
    useState<User | null>(null);

  useEffect(() => {
    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,

        set,

        () => set(null)
      );
    }
  }, []);

  return (
    <>
      {children}

      {user && (
        <Operations
          key={user.uid}
          user={user}
        />
      )}
    </>
  );
}
