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

type Machine = {
  id: string;
  version: number;
  mode: string;
  state: string;
  limit: number;
  reported: number;
  seen: number;
  active: number;
  available: number;
  overdue: number;
  online: boolean;
  image: string;
};

type View = {
  enabled: boolean;

  workers: Machine[];

  next: string;

  history: {
    id: string;
    version: number;
    action: string;
    by: string;
    at: number;
  }[];
};

const button =
  "rounded-lg border border-cyan-300/50 px-3 py-2 disabled:opacity-40";

const field =
  "rounded-lg bg-slate-950 p-2";

const date = (at: number) =>
  new Date(at).toLocaleString(
    "en-ZA",
    {
      timeZone: "Africa/Johannesburg"
    }
  ) + " SAST";

async function request(
  user: User,
  after = "",
  body?: object
) {
  const res = await fetch(
    "/api/admin/workers?after=" +
      encodeURIComponent(after),

    {
      method: body ? "POST" : "GET",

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
        "Check owner access and worker settings."
    );
  }

  return data;
}

function Workers({
  user
}: {
  user: User;
}) {
  const [view, set] =
    useState<View>();

  const [busy, lock] =
    useState(true);

  const [message, say] =
    useState("Loading workers…");

  const [secret, show] =
    useState("");

  const [cursor, page] =
    useState("");

  useEffect(() => {
    let active = true;

    request(user)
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

  async function run(
    after: string,
    action = "",
    w?: Machine,
    form?: FormData
  ) {
    if (busy || secret) return;

    const id =
      w?.id ??
      String(form?.get("id") ?? "");

    if (
      action &&
      !confirm(
        action +
        " · " +
        id +
        (
          action === "revoke"
            ? " permanently?"
            : "?"
        )
      )
    ) {
      return;
    }

    lock(true);

    try {
      if (action) {
        const extra =
          action === "register"
            ? {
                image:
                  form?.get("image"),

                mode:
                  form?.get("mode"),

                limit:
                  Number(form?.get("limit"))
              }

            : action === "resize"
              ? {
                  limit:
                    Number(form?.get("limit"))
                }

              : {};

        const result = await request(
          user,

          "",

          {
            action,

            id,

            version: w?.version ?? 0,

            confirmed: true,

            ...extra
          }
        );

        if (result.secret) {
          show(
            id +
            " · " +
            result.secret
          );
        }
      }

      set(
        await request(user, after)
      );

      page(after);

      say(
        action
          ? "Worker settings saved."
          : "Updated."
      );
    } catch (e) {
      say(
        (
          e instanceof Error
            ? e.message
            : "Request unconfirmed."
        ) +
        " Refresh before retrying."
      );
    } finally {
      lock(false);
    }
  }

  return (
    <section className="glass-panel mx-auto my-5 max-w-6xl space-y-4 break-words p-6">
      <h2 className="text-2xl font-bold">
        Processing machines
      </h2>

      <p role="status">
        {message}
      </p>

      {secret && (
        <div className="space-y-2 rounded border border-amber-400 p-4">
          <p>
            Save this machine credential securely
            now. It cannot be retrieved again.
          </p>

          <code className="block select-all">
            {secret}
          </code>

          <button
            className={button}
            onClick={() => show("")}
          >
            I saved the credential
          </button>
        </div>
      )}

      <fieldset
        disabled={busy || !!secret}
        className="space-y-4"
      >
        <button
          className={button}
          onClick={() => run(cursor)}
        >
          Refresh
        </button>

        {view && (
          <>
            <p>
              Pool{" "}

              {view.enabled
                ? "on"
                : "off"}

              {" · "}

              Availability reflects the last refresh.
            </p>

            <form
              className="flex flex-wrap gap-2"

              onSubmit={e => {
                e.preventDefault();

                void run(
                  "",
                  "register",
                  undefined,
                  new FormData(e.currentTarget)
                );
              }}
            >
              <input
                required
                className={field}
                aria-label="Machine ID"
                placeholder="worker-001"
                name="id"
                pattern="[a-z][a-z0-9\-]{2,47}"
              />

              <select
                name="mode"
                className={field}
                aria-label="Environment"
              >
                <option value="test">
                  Test
                </option>

                <option value="live">
                  Live
                </option>
              </select>

              <input
                required
                className={field}
                aria-label="Checker image digest"
                name="image"
                placeholder="64-character image digest"
                pattern="[a-f0-9]{64}"
              />

              <input
                required
                className={field}
                aria-label="Build limit"
                name="limit"
                type="number"
                min={1}
                max={8}
                defaultValue={1}
              />

              <button className={button}>
                Register machine
              </button>
            </form>

            {!view.workers.length && (
              <p>
                No machines on this page.
              </p>
            )}

            {view.workers.map(w => (
              <article
                key={w.id + "-" + w.version}
                className="space-y-2 border-t border-white/20 py-3"
              >
                <h3>
                  {w.id}
                  {" · "}
                  {w.mode}
                  {" · "}
                  {w.state}
                  {" · "}

                  {w.online
                    ? "online"
                    : "offline"}
                </h3>

                <p>
                  Last contact
                  {" · "}

                  {w.seen
                    ? date(w.seen)
                    : "Never"}
                </p>

                <p>
                  Limit {w.limit}
                  {" · "}
                  Reported {w.reported}
                  {" · "}
                  Active {w.active}
                  {" · "}
                  Free {w.available}
                  {" · "}
                  Overdue {w.overdue}
                </p>

                <details>
                  <summary>
                    Checker image
                  </summary>

                  <code>
                    {w.image}
                  </code>
                </details>

                {w.state !== "revoked" && (
                  <div className="flex flex-wrap gap-2">
                    {w.state === "ready"
                      ? (
                          <button
                            className={button}

                            onClick={() =>
                              run(cursor, "drain", w)
                            }
                          >
                            Drain
                          </button>
                        )
                      : (
                          <>
                            <button
                              className={button}

                              disabled={
                                !w.online ||
                                !w.reported
                              }

                              onClick={() =>
                                run(cursor, "enable", w)
                              }
                            >
                              Enable
                            </button>

                            <button
                              className={button}

                              disabled={!!w.active}

                              onClick={() =>
                                run(cursor, "rotate", w)
                              }
                            >
                              Rotate key
                            </button>
                          </>
                        )}

                    <form
                      onSubmit={e => {
                        e.preventDefault();

                        void run(
                          cursor,

                          "resize",

                          w,

                          new FormData(
                            e.currentTarget
                          )
                        );
                      }}
                    >
                      <input
                        required
                        className={field}
                        name="limit"
                        type="number"
                        min={Math.max(1, w.active)}
                        max={8}

                        aria-label={
                          "Build limit for " + w.id
                        }

                        defaultValue={w.limit}
                      />

                      <button className={button}>
                        Resize
                      </button>
                    </form>

                    <button
                      className={button}

                      onClick={() =>
                        run(cursor, "revoke", w)
                      }
                    >
                      Revoke permanently
                    </button>
                  </div>
                )}
              </article>
            ))}

            {cursor && (
              <button
                className={button}
                onClick={() => run("")}
              >
                First page
              </button>
            )}

            {view.next && (
              <button
                className={button}
                onClick={() => run(view.next)}
              >
                Next page
              </button>
            )}

            <h3>
              Latest worker changes
            </h3>

            {view.history.map(h => (
              <p
                key={h.id + "-" + h.version}
              >
                {date(h.at)}
                {" · "}
                {h.by}
                {" · "}
                {h.id}
                {" · "}
                {h.action}
              </p>
            ))}
          </>
        )}
      </fieldset>
    </section>
  );
}

export default function WorkerPanel({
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
        <Workers
          user={user}
          key={user.uid}
        />
      )}
    </>
  );
}
