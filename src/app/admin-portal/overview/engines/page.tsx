"use client";

import {
  useEffect,
  useState
} from "react";

import {
  onAuthStateChanged
} from "firebase/auth";

import {
  clientAuth
} from "../../../../lib/clientAuth";

import {
  useLanguage
} from "../../../../i18n/Language";

import type {
  Job
} from "../../../../lib/engineQueue";

type Row = Job & {
  id: string;
};

type Report = {
  flags: Record<string, boolean>;

  counts: Record<string, number>;

  rows: Row[];

  usage: {
    tokens: number;
    cost: number;
  };

  planning: number[];

  events: {
    actor: string;
    at: number;
    action: string;
    target: string;
    reason: string;
  }[];
};

const labels: Record<string, string> = {
  core: "StockAI-CORE",

  website: "Website",

  apps: "Applications",

  software: "Software",

  business: "Complete Business"
};

export default function Engines() {
  const {
    t,
    money,
    number,
    locale
  } = useLanguage();

  const [data, setData] =
    useState<Report | null>(null);

  const [owner, setOwner] =
    useState("");

  const [message, say] =
    useState(t("loading"));

  const [busy, lock] =
    useState(false);

  const time = (ms: number) =>
    new Date(ms).toLocaleString(
      locale,

      {
        timeZone:
          "Africa/Johannesburg"
      }
    );

  useEffect(() => {
    const auth = clientAuth();

    if (!auth) {
      say("Accounts are offline.");

      return;
    }

    let version = 0;

    const stop = onAuthStateChanged(
      auth,

      async user => {
        const id = ++version;

        setData(null);

        if (!user) {
          location.replace(
            "/signin"
          );

          return;
        }

        try {
          const res = await fetch(
            "/api/admin/engines" +
              location.search,

            {
              cache: "no-store",

              headers: {
                Authorization:
                  "Bearer " +
                  (
                    await user.getIdToken()
                  )
              }
            }
          );

          if (!res.ok) {
            throw Error();
          }

          const result =
            await res.json();

          if (id === version) {
            setOwner(user.uid);

            setData(result);

            say("");
          }
        } catch {
          if (id === version) {
            say(
              "Check administrator access, connection and indexes."
            );
          }
        }
      }
    );

    return () => {
      version++;

      stop();
    };
  }, []);

  async function change(
    action: string,

    engine: string,

    row?: Row
  ) {
    const user =
      clientAuth()?.currentUser;

    if (
      !user ||
      user.uid !== owner ||
      busy
    ) {
      return;
    }

    const reason = prompt(
      action +
        " · " +
        (
          row?.id ??
          labels[engine]
        ) +
        " — enter a reason (500 characters maximum)"
    );

    if (!reason?.trim()) {
      return;
    }

    if (reason.length > 500) {
      say("Reason too long.");

      return;
    }

    lock(true);

    try {
      const res = await fetch(
        "/api/admin/engines",

        {
          method: "POST",

          headers: {
            Authorization:
              "Bearer " +
              (
                await user.getIdToken()
              ),

            "Content-Type":
              "application/json"
          },

          body: JSON.stringify({
            action,

            engine,

            id: row?.id,

            updated:
              row?.updated,

            reason
          })
        }
      );

      if (!res.ok) {
        throw Error();
      }

      location.reload();
    } catch {
      say(
        "Change not confirmed. Refresh before retrying."
      );

      lock(false);
    }
  }

  const panel =
    "glass-panel space-y-3 break-words p-5";

  const button =
    "rounded-xl border border-cyan-300/40 px-4 py-2 text-cyan-200";

  return (
    <section className="mx-auto max-w-6xl space-y-5 p-6">
      <h1 className="gradient-text text-4xl font-bold">
        Engine operations
      </h1>

      <p role="status">
        {message}
      </p>

      {data && (
        <fieldset
          disabled={busy}
          className="min-w-0 space-y-5"
        >
          <p>
            These settings control new
            job starts.

            Running builds continue.

            Enabled does not confirm
            a worker is online.
          </p>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Object.entries(
              labels
            ).map(([key, label]) => {
              const on =
                data.flags[key];

              const action = on
                ? "pause"
                : "enable";

              return (
                <article
                  key={key}
                  className={panel}
                >
                  <h2 className="text-xl font-bold">
                    {label}
                  </h2>

                  <p>
                    {!on
                      ? "Paused"
                      : data.flags.core
                        ? "Enabled"
                        : "Waiting for CORE"}
                  </p>

                  <button
                    className={button}

                    onClick={() =>
                      change(
                        action,
                        key
                      )
                    }
                  >
                    {on
                      ? "Pause"
                      : "Enable"}
                  </button>
                </article>
              );
            })}
          </div>

          <article className={panel}>
            <h2>
              Recorded CORE usage ·
              all attempts
            </h2>

            <p>
              {number(
                data.usage.tokens
              )}

              {" "}tokens ·{" "}

              {money(
                data.usage.cost / 100
              )}

              {" "}operating cost
            </p>

            <p>
              Legacy website planning

              {" "}·{" "}

              {data.planning[0]}

              {" "}queued ·{" "}

              {data.planning[1]}

              {" "}completed
            </p>
          </article>

          <nav className="flex flex-wrap gap-3">
            <a
              className={button}
              href="/admin-portal/overview/engines"
            >
              Latest
            </a>

            {Object.entries(
              data.counts
            ).map(([s, n]) => (
              <a
                className={button}

                key={s}

                href={
                  "?status=" + s
                }
              >
                {s} · {number(n)}
              </a>
            ))}

            <button
              className={button}

              onClick={() =>
                location.reload()
              }
            >
              Refresh
            </button>
          </nav>

          <h2>
            Latest 40 matching jobs · SAST
          </h2>

          {!data.rows.length && (
            <p>
              No matching builds.
            </p>
          )}

          {data.rows.map(row => {
            const action =
              row.status === "queued"
                ? "hold"
                : row.status === "held"
                  ? "release"
                  : row.status === "failed" &&
                    row.retryable
                    ? "retry"
                    : "";

            return (
              <article
                className={panel}

                key={row.id}
              >
                <h3>
                  {labels[row.engine]}

                  {" "}· {row.id}

                  {" "}· {row.status}
                </h3>

                <p>
                  {row.stage}

                  {" "}· {row.progress}%

                  {" "}·{" "}

                  {time(row.updated)}
                </p>

                <progress
                  className="w-full"

                  aria-label="Build progress"

                  value={row.progress}

                  max={100}
                />

                <p>
                  {row.attempts}

                  {" "}attempts ·{" "}

                  {number(row.tokens)}

                  {" "}tokens ·{" "}

                  {money(
                    row.costCents / 100
                  )}
                </p>

                {action && (
                  <button
                    className={button}

                    onClick={() =>
                      change(
                        action,
                        row.engine,
                        row
                      )
                    }
                  >
                    {action}
                  </button>
                )}
              </article>
            );
          })}

          <article className={panel}>
            <h2>
              Latest 15 administrator actions
            </h2>

            {data.events.map(
              (e, i) => (
                <p key={i}>
                  {time(e.at)}

                  {" "}· {e.actor}

                  {" "}· {e.action}

                  {" "}· {e.target}

                  {" "}· {e.reason}
                </p>
              )
            )}
          </article>
        </fieldset>
      )}
    </section>
  );
}
