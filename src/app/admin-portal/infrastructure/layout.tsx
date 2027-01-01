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

type View = {
  model: null | {
    name: string;

    id: string;

    status: string;

    version: number;

    queue: string | null;

    evaluation: null | {
      passed: boolean;

      successes: number;

      total: number;

      at: number;
    };
  };

  jobs: {
    id: string;

    status: string;

    count: number;

    at: number;
  }[];
};

const btn =
  "rounded-lg border border-cyan-300/50 px-3 py-2 disabled:opacity-40";

const date = (
  at: number
) =>
  new Date(at).toLocaleString(
    "en-ZA",
    {
      timeZone:
        "Africa/Johannesburg"
    }
  ) + " SAST";

async function call(
  user: User,
  body?: object
) {
  const res = await fetch(
    "/api/admin/models",
    {
      method:
        body ? "POST" : "GET",

      cache: "no-store",

      headers: {
        Authorization:
          "Bearer " +
          await user.getIdToken(),

        "Content-Type":
          "application/json"
      },

      body: body
        ? JSON.stringify(body)
        : undefined
    }
  );

  const data = await res.json();

  if (!res.ok) {
    throw Error(
      data.error ||
        "Refresh and check owner access or model version."
    );
  }

  return data;
}

function Models({
  user
}: {
  user: User;
}) {
  const [view, set] =
    useState<View>();

  const [busy, lock] =
    useState(true);

  const [msg, say] =
    useState("Loading model…");

  const [selection, edit] =
    useState("");

  useEffect(() => {
    let active = true;

    call(user)
      .then(d => {
        if (active) {
          set(d);

          say("");
        }
      })
      .catch(() => {
        if (active) {
          say(
            "Verified owner access required."
          );
        }
      })
      .finally(() => {
        if (active) {
          lock(false);
        }
      });

    return () => {
      active = false;
    };
  }, [user]);

  const m = view?.model;

  const pending =
    m?.queue === "queued" ||
    m?.queue === "running";

  async function run(
    action = "",
    id = m?.id
  ) {
    if (busy) return;

    if (
      action &&
      !confirm(
        action +
        " · " +
        (
          action === "cancel"
            ? id
            : m?.name
        ) +
        "?"
      )
    ) {
      return;
    }

    lock(true);

    try {
      if (action) {
        let extra = {};

        if (action === "train") {
          const {
            scope,
            items
          } = JSON.parse(selection);

          extra = {
            scope,
            items
          };
        }

        await call(
          user,
          {
            action,

            id,

            version: m?.version,

            confirmed: true,

            ...extra
          }
        );

        if (action === "train") {
          edit("");
        }
      }

      set(
        await call(user)
      );

      say(
        action
          ? "Request recorded. Refresh for worker results."
          : "Updated."
      );
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Refresh before retrying."
      );
    } finally {
      lock(false);
    }
  }

  return (
    <section className="glass-panel mx-auto my-5 max-w-6xl space-y-4 break-words p-6">
      <h2 className="text-2xl font-bold">
        Private AI models
      </h2>

      <button
        className={btn}

        disabled={busy}

        onClick={() => run()}
      >
        Refresh model and jobs
      </button>

      <p role="status">
        {msg}
      </p>

      {view && !m && (
        <p>
          No private model configured.
        </p>
      )}

      {m && (
        <>
          <p>
            {m.name}

            {" · Version "}

            {m.version}

            {" · "}

            {m.status}

            {" · Evaluation "}

            {m.queue || "idle"}
          </p>

          {m.evaluation && (
            <p>
              {m.evaluation.successes}
              /
              {m.evaluation.total}

              {" passed · "}

              {date(m.evaluation.at)}
            </p>
          )}

          <div className="flex flex-wrap gap-2">
            {m.status === "unregistered" && (
              <button
                className={btn}

                disabled={busy}

                onClick={() =>
                  run("register")
                }
              >
                Register
              </button>
            )}

            {[
              "candidate",
              "evaluated"
            ].includes(m.status) && (
              <button
                className={btn}

                disabled={
                  busy || pending
                }

                onClick={() =>
                  run("evaluate")
                }
              >
                Queue evaluation
              </button>
            )}

            {m.status === "evaluated" &&
              m.evaluation?.passed && (
                <button
                  className={btn}

                  disabled={
                    busy || pending
                  }

                  onClick={() =>
                    run("approve")
                  }
                >
                  Approve model
                </button>
              )}

            {[
              "candidate",
              "evaluated",
              "approved"
            ].includes(m.status) && (
              <button
                className={btn}

                disabled={busy}

                onClick={() =>
                  run("retire")
                }
              >
                Retire permanently
              </button>
            )}
          </div>

          {m.status === "approved" && (
            <details>
              <summary>
                Queue consented layout training
              </summary>

              <p>
                Enter a project scope and selected
                component references as JSON.
                Never paste source code or credentials.
              </p>

              <textarea
                className="w-full rounded bg-slate-950 p-3"

                aria-label="Training selection"

                rows={5}

                placeholder='{"scope":{"owner":"…","project":"…","mode":"test"},"items":[{"path":"src/app/page.tsx","key":"…"}]}'

                value={selection}

                onChange={e =>
                  edit(e.target.value)
                }
              />

              <button
                className={btn}

                disabled={
                  busy ||
                  !selection.trim()
                }

                onClick={() =>
                  run("train")
                }
              >
                Queue training
              </button>
            </details>
          )}
        </>
      )}

      <h3>
        Latest training jobs
      </h3>

      {view && !view.jobs.length && (
        <p>
          No jobs recorded.
        </p>
      )}

      {view?.jobs.map(j => (
        <p key={j.id}>
          {date(j.at)}

          {" · "}

          {j.id.slice(0, 12)}

          {" · "}

          {j.count}

          {" samples · "}

          {j.status}

          {" "}

          {[
            "queued",
            "running"
          ].includes(j.status) && (
            <button
              className={btn}

              disabled={busy}

              onClick={() =>
                run("cancel", j.id)
              }
            >
              Cancel job
            </button>
          )}
        </p>
      ))}
    </section>
  );
}

export default function InfrastructureLayout({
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
      {children}

      {user && (
        <Models
          key={user.uid}
          user={user}
        />
      )}
    </>
  );
}
