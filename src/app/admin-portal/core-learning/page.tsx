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

/* ==========================================
   STOCKAI-CORE INTELLIGENCE DASHBOARD
   ========================================== */

type Team = {
  team: string;
  features: string[];
  checked: number;
  rate: number | null;
  paused: boolean;
  revision: number;

  lessons: {
    issue: string;
    tip: string;
    count: number;
  }[];
};

type Sector = {
  id: string;
  title: string;
  total: number;
  repaired: number;
  coverage: number | null;
  available: number;

  features: {
    name: string;
    count: number;
  }[];

  templates: {
    key: string;
    label: string;
    checked: number;
    matched: number;
  }[];
};

type Report = {
  rows: Team[];
  sectors: Sector[] | null;
};

const button =
  "rounded-lg border border-cyan-400 px-4 py-2 disabled:opacity-50";

/* ==========================================
   OWNER INTELLIGENCE CONSOLE
   ========================================== */

function Console({
  user
}: {
  user: User;
}) {
  const [mode, select] =
    useState("test");

  const [data, show] =
    useState<Report | null>(null);

  const [busy, lock] =
    useState(false);

  const [notice, say] =
    useState("");

  async function run(team?: Team) {
    if (busy) return;

    const reason = team
      ? window.prompt(
          (
            team.paused
              ? "Resume "
              : "Pause "
          ) +

          team.team +

          " guidance for new " +

          mode +

          " builds? Enter an audit reason (300 characters maximum)."
        )?.trim()
      : "";

    if (team && !reason) return;

    if (
      reason &&
      reason.length > 300
    ) {
      return say(
        "Use 300 characters or fewer."
      );
    }

    lock(true);
    say("");

    try {
      const res = await fetch(
        "/api/admin/core-learning",

        {
          method: "POST",
          cache: "no-store",

          headers: {
            Authorization:
              "Bearer " +
              await user.getIdToken(),

            "Content-Type":
              "application/json"
          },

          body: JSON.stringify(
            team
              ? {
                  mode,
                  action: "control",
                  team: team.team,
                  paused: !team.paused,
                  revision: team.revision,
                  reason
                }
              : {
                  mode,
                  action: "list"
                }
          )
        }
      );

      if (!res.ok) {
        show(null);

        return say(
          res.status === 403
            ? "Owner access required."
            : res.status === 409
              ? "Settings changed. Refresh the report."
              : "Request failed. Refresh the report."
        );
      }

      const result = await res.json();

      if (!team) {
        show(result);
      } else {
        show(
          prev =>
            prev && ({
              ...prev,

              rows: prev.rows.map(
                r =>
                  r.team === team.team
                    ? {
                        ...r,
                        paused: result.paused,
                        revision: result.revision
                      }
                    : r
              )
            })
        );

        say(
          team.team +
          (
            result.paused
              ? " guidance paused."
              : " guidance resumed."
          )
        );
      }
    } catch {
      show(null);

      say(
        "Request unconfirmed. Refresh before retrying."
      );
    } finally {
      lock(false);
    }
  }

  return (
    <fieldset
      disabled={busy}
      className="space-y-5"
    >
      <label>
        Environment{" "}

        <select
          className="rounded-lg bg-slate-900 p-2"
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
            Live
          </option>
        </select>
      </label>

      <button
        className={button + " ml-3"}
        onClick={() => run()}
      >
        Refresh report
      </button>

      <p
        role="status"
        className="text-cyan-200"
      >
        {busy ? "Working…" : notice}
      </p>

      {data && (
        <>
          <h2 className="text-xl">
            Specialist experience
          </h2>

          <p>
            Eligible packages can count toward
            multiple teams. Pausing affects
            new assignments only. Existing
            plans keep their guidance and
            eligible outcomes continue to count.
          </p>

          <div className="grid gap-4 md:grid-cols-2">
            {data.rows.map(r => (
              <article
                key={r.team}
                className="glass-panel space-y-3 p-5"
              >
                <h3 className="text-xl capitalize">
                  {r.team}
                </h3>

                <p>
                  {r.features.join(", ") ||
                    "Builds without another matching specialist"}
                </p>

                <p>
                  {r.checked} eligible builds
                  {" "}·{" "}

                  {r.rate === null
                    ? "Rate unavailable"
                    : r.rate +
                      "% without recorded repairs"}
                </p>

                {r.rate !== null && (
                  <progress
                    className="w-full"
                    aria-label="Without recorded repairs"
                    value={r.rate}
                    max={100}
                  />
                )}

                <p>
                  Guidance{" "}
                  {r.paused
                    ? "paused"
                    : "enabled"}
                </p>

                <details>
                  <summary>
                    Repair categories
                    {" "}({r.lessons.length})
                  </summary>

                  {r.lessons.map(l => (
                    <p
                      className="mt-2"
                      key={l.issue}
                    >
                      <strong>
                        {l.issue} · {l.count} builds
                      </strong>

                      {" "}— {l.tip}
                    </p>
                  ))}
                </details>

                <button
                  className={button}
                  onClick={() => run(r)}
                >
                  {r.paused ? "Resume" : "Pause"}
                  {" "}guidance
                </button>
              </article>
            ))}
          </div>

          <h2 className="text-xl">
            Sector experience
          </h2>

          <p>
            Coverage measures the share of
            catalogue modules seen in eligible
            packages. Template matches require
            identical source content.
          </p>

          {data.sectors
            ? data.sectors.map(s => (
                <details
                  key={s.id}
                  className="glass-panel p-4"
                >
                  <summary>
                    {s.title} · {s.total} packages
                    {" "}·{" "}

                    {s.coverage === null
                      ? "No coverage data"
                      : s.coverage + "% module coverage"}
                  </summary>

                  <p>
                    {s.repaired} packages needed repairs
                    {" "}·{" "}
                    {s.features.length} of {s.available}
                    {" "}modules seen
                  </p>

                  <p>
                    {s.features.map(
                      f =>
                        f.name +
                        " (" +
                        f.count +
                        ")"
                    ).join(", ")}
                  </p>

                  {s.templates.map(t => (
                    <p key={t.key}>
                      {t.label} ·{" "}
                      {t.matched}/{t.checked} matches
                    </p>
                  ))}
                </details>
              ))
            : (
                <p>
                  Sector report unavailable.
                </p>
              )}
        </>
      )}
    </fieldset>
  );
}

/* ==========================================
   SUPER ADMIN AUTHENTICATION
   ========================================== */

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
        CORE Intelligence
      </h1>

      {user === undefined
        ? "Checking access…"
        : user
          ? (
              <Console
                key={user.uid}
                user={user}
              />
            )
          : (
              <a href="/signin">
                Sign in as owner
              </a>
            )}
    </main>
  );
}
