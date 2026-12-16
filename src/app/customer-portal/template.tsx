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
} from "../../lib/clientAuth";

import {
  features,
  normalise,
  options,
  suggest,
  type Feature
} from "../../lib/projectFinance";

type Project = {
  id: string;
  title: string;
};

type Plan = {
  mode: string;
  version: number;
  selected: Feature[];
};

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
        <Planner
          key={user.uid}
          user={user}
        />
      )}

      {children}
    </>
  );
}

function Planner({
  user
}: {
  user: User;
}) {
  const [projects, list] =
    useState<Project[]>([]);

  const [project, choose] =
    useState("");

  const [plan, show] =
    useState<Plan>();

  const [brief, write] =
    useState("");

  const [selected, pick] =
    useState<Feature[]>([]);

  const [busy, wait] =
    useState(false);

  const [message, tell] =
    useState("");

  const suggestions = suggest(
    brief
  );

  async function run(
    action:
      | "projects"
      | "load"
      | "save"
  ) {
    wait(true);

    tell("");

    try {
      const headers = {
        Authorization:
          "Bearer " +
          await user.getIdToken(),

        "Content-Type":
          "application/json"
      };

      if (action === "projects") {
        const res = await fetch(
          "/api/portal",

          {
            headers,

            cache: "no-store"
          }
        );

        if (!res.ok) {
          throw Error(
            "Customer account required"
          );
        }

        const data = await res.json();

        list(data.projects);

        choose("");

        show(undefined);

        write("");

        pick([]);

        if (!data.projects.length) {
          tell(
            "No projects available."
          );
        }

        return;
      }

      const res = await fetch(
        "/api/portal/finance",

        {
          method: "POST",

          headers,

          body: JSON.stringify({
            action,

            project,

            selected,

            version: plan?.version,

            mode: plan?.mode
          })
        }
      );

      const data = await res.json();

      if (!res.ok) {
        throw Error(data.error);
      }

      show(data);

      pick(data.selected);

      tell(
        action === "save"
          ? "Requirements saved. No charge or build started."
          : "Requirements loaded."
      );
    } catch (e) {
      tell(
        e instanceof Error
          ? e.message
          : "Try again"
      );
    } finally {
      wait(false);
    }
  }

  return (
    <details
      className="
        mx-auto
        max-w-5xl
        rounded-xl
        border
        border-cyan-900
        bg-slate-950
        p-5
        text-white
      "
    >
      <summary
        className="
          cursor-pointer
          text-cyan-200
        "
      >
        CORE · Plan financial features
      </summary>

      <fieldset
        disabled={busy}
        className="mt-4 space-y-4"
      >
        <button
          onClick={() => run("projects")}
        >
          Load my projects
        </button>

        {!!projects.length && (
          <div
            className="
              flex
              flex-wrap
              gap-4
            "
          >
            <select
              aria-label="Project"
              className="
                rounded
                bg-slate-800
                p-2
              "
              value={project}
              onChange={e => {
                choose(e.target.value);

                show(undefined);

                pick([]);

                write("");

                tell("");
              }}
            >
              <option value="">
                Choose a project
              </option>

              {projects.map(p => (
                <option
                  key={p.id}
                  value={p.id}
                >
                  {p.title}

                  {" · "}

                  {p.id}
                </option>
              ))}
            </select>

            <button
              disabled={!project}
              onClick={() => run("load")}
            >
              Load saved requirements
            </button>
          </div>
        )}

        {plan && (
          <>
            <p>
              Environment · {plan.mode}

              {" · Saved version "}

              {plan.version}
            </p>

            <label className="block">
              Describe your business needs.
              This text stays in your browser.

              <textarea
                className="
                  block
                  w-full
                  rounded
                  bg-slate-800
                  p-3
                "
                maxLength={3000}
                value={brief}
                onChange={e =>
                  write(e.target.value)
                }
                placeholder="We manage construction projects, supplier costs and staff wages."
              />
            </label>

            {!!suggestions.length && (
              <button
                className="text-cyan-200"
                onClick={() => {
                  pick(
                    normalise([
                      ...new Set([
                        ...selected,
                        ...suggestions
                      ])
                    ])
                  );

                  tell(
                    "Review before saving."
                  );
                }}
              >
                Add suggestions

                {" · "}

                {suggestions
                  .map(k => features[k])
                  .join(", ")}
              </button>
            )}

            <div
              className="
                grid
                gap-3
                sm:grid-cols-2
              "
            >
              {options.map(k => (
                <label key={k}>
                  <input
                    type="checkbox"
                    checked={
                      selected.includes(k)
                    }
                    disabled={
                      k === "ledger" &&
                      selected.length > 1
                    }
                    onChange={e => {
                      pick(
                        normalise(
                          e.target.checked
                            ? [
                                ...selected,
                                k
                              ]
                            : selected.filter(
                                x => x !== k
                              )
                        )
                      );

                      tell(
                        "Unsaved changes."
                      );
                    }}
                  />

                  {" "}

                  {features[k]}
                </label>
              ))}
            </div>

            <p>
              Financial modules include a ledger.
              These selections request features
              for a future quote.
            </p>

            <button
              className="
                rounded
                bg-cyan-800
                px-4
                py-2
              "
              onClick={() => run("save")}
            >
              Save requirements
            </button>
          </>
        )}
      </fieldset>

      <p role="status">
        {busy
          ? "Checking…"
          : message}
      </p>
    </details>
  );
}
