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

const button =
  "rounded-lg border border-cyan-400 px-4 py-2 disabled:opacity-50";

function Console({
  user
}: {
  user: User;
}) {
  const [mode, select] =
    useState("test");

  const [rows, show] =
    useState<Team[]>([]);

  const [busy, lock] =
    useState(false);

  const [notice, say] =
    useState("");

  async function run(
    team?: Team
  ) {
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

          " builds? Enter the reason for your audit log (300 characters maximum)."
        )?.trim()

      : "";

    if (team && !reason) {
      return;
    }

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

                  team:
                    team.team,

                  paused:
                    !team.paused,

                  revision:
                    team.revision,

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
        show([]);

        return say(
          res.status === 403
            ? "Owner access required."

            : res.status === 409
              ? "Settings changed. Refresh the report."

              : "Request failed. Refresh the report."
        );
      }

      const data =
        await res.json();

      if (!team) {
        show(data.rows);
      } else {
        show(
          rows.map(
            r =>
              r.team === team.team
                ? {
                    ...r,

                    paused:
                      data.paused,

                    revision:
                      data.revision
                  }

                : r
          )
        );

        say(
          team.team +

          (
            data.paused
              ? " guidance paused."
              : " guidance resumed."
          )
        );
      }
    } catch {
      show([]);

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

            show([]);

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
        {busy
          ? "Working…"
          : notice}
      </p>

      <div className="grid gap-4 md:grid-cols-2">
        {rows.map(r => (
          <article
            key={r.team}
            className="glass-panel space-y-3 p-5"
          >
            <h2 className="text-xl capitalize">
              {r.team}
            </h2>

            <p>
              {r.features.join(", ") ||
                "Builds without another matching specialist"}
            </p>

            <p>
              {r.checked} eligible builds ·{" "}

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
                Recorded repair categories
                {" "}({r.lessons.length})
              </summary>

              {r.lessons.map(l => (
                <p
                  className="mt-2"
                  key={l.issue}
                >
                  <strong>
                    {l.issue} ·{" "}
                    {l.count} builds
                  </strong>

                  {" "}—{" "}

                  {l.tip}
                </p>
              ))}
            </details>

            <button
              className={button}
              onClick={() => run(r)}
            >
              {r.paused
                ? "Resume"
                : "Pause"}{" "}

              guidance
            </button>
          </article>
        ))}
      </div>
    </fieldset>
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
        CORE Intelligence
      </h1>

      <h2 className="text-xl text-cyan-200">
        Website specialist experience
      </h2>

      <p>
        Only verified packages eligible for
        shared learning count. A build can
        appear under several teams.
        Pausing affects new assignments only.
        Existing plans keep their guidance
        and eligible outcomes continue to count.
      </p>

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
