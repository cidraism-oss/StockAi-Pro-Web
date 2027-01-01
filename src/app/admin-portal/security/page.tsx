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

import type {
  Area,
  Policy
} from "@/lib/securityPolicy";

type Row = {
  id: string;
  actor: string;
  feed: string;
  last: number;
  status: string;
  peak: number;
  level: string;
};

type Detail = Row & {
  version: string;
  actions: string[];
  until: number;
  related?: string;

  events: {
    id: string;
    action: string;
    by: string;
    at: number;
    note: string;
    expires: number;
  }[];
};

const home = "/admin-portal/security";

const link = "text-cyan-200 underline";

const field =
  "rounded-lg bg-slate-950 p-2";

const button =
  "rounded-lg border border-cyan-300/50 px-4 py-2 disabled:opacity-50";

const time = (n: number) =>
  new Date(n).toLocaleString(
    "en-ZA",
    {
      timeZone: "Africa/Johannesburg"
    }
  ) + " SAST";

async function call(
  user: User,
  path: string,
  body?: object
) {
  const res = await fetch(
    "/api/admin/shield/" + path,
    {
      method: body ? "POST" : "GET",

      cache: "no-store",

      headers: {
        Authorization:
          "Bearer " + await user.getIdToken(),

        "Content-Type": "application/json"
      },

      body: body
        ? JSON.stringify(body)
        : undefined
    }
  );

  const data = await res.json();

  if (!res.ok) {
    throw Error(
      res.status === 409
        ? "Record changed. Refresh before retrying."
        : data.error ||
          "Request unconfirmed. Refresh and check owner access and scanner settings."
    );
  }

  return data;
}

function Controls({
  user
}: {
  user: User;
}) {
  const [draft, set] =
    useState<Policy>();

  const [scanner, mode] =
    useState("");

  const [note, write] =
    useState("");

  const [busy, lock] =
    useState(false);

  const [msg, say] =
    useState("Loading policy…");

  useEffect(() => {
    let active = true;

    call(user, "policy")
      .then(d => {
        if (active) {
          set(d.current);
          mode(d.scanner);
          say("");
        }
      })
      .catch(() => {
        if (active) {
          say(
            "Cannot read policy. Check owner access."
          );
        }
      });

    return () => {
      active = false;
    };
  }, [user]);

  async function run(save: boolean) {
    if (!draft || busy) return;

    if (
      save &&
      (
        !note.trim() ||
        !confirm(
          "Apply these website security settings now?"
        )
      )
    ) {
      return;
    }

    lock(true);

    try {
      if (save) {
        const d = await call(
          user,
          "policy",
          {
            ...draft,
            note,
            confirmed: true
          }
        );

        set(d.current);
        mode(d.scanner);
        write("");

        say(
          "Saved version " +
            d.current.version
        );
      } else {
        const d = await call(
          user,
          "scanner",
          {}
        );

        mode(d.mode);

        say(
          d.ready
            ? "Sample cleared at " +
                time(d.checkedAt)
            : "Scanner disabled."
        );
      }
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Refresh and check the saved policy."
      );
    } finally {
      lock(false);
    }
  }

  return (
    <section className="space-y-3 border-b border-white/20 pb-5">
      <h2 className="text-xl">
        Website security settings
      </h2>

      {draft && (
        <fieldset
          disabled={busy}
          className="space-y-3"
        >
          <legend>
            Version {draft.version}
            {" · "}
            Scanner {scanner}
          </legend>

          <label>
            Request limits per account per minute{" "}

            <select
              className={field}
              value={draft.mode}
              onChange={e =>
                set({
                  ...draft,
                  mode:
                    e.target.value as Policy["mode"]
                })
              }
            >
              <option value="monitor">
                Record excess requests
              </option>

              <option value="enforce">
                Block excess requests
              </option>
            </select>
          </label>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {(
              Object.keys(
                draft.limits
              ) as Area[]
            ).map(k => (
              <label
                key={k}
                className="capitalize"
              >
                {k}

                <input
                  className={field + " w-full"}
                  type="number"
                  min={1}
                  max={600}
                  value={draft.limits[k] || ""}
                  onChange={e =>
                    set({
                      ...draft,

                      limits: {
                        ...draft.limits,
                        [k]: Number(e.target.value)
                      }
                    })
                  }
                />
              </label>
            ))}
          </div>

          <p>
            Use whole numbers from 1 to 600.
            Scanner connection settings are
            managed on the server.
          </p>

          <label className="block">
            <input
              type="checkbox"
              checked={draft.requireScan}
              onChange={e =>
                set({
                  ...draft,
                  requireScan: e.target.checked
                })
              }
            />
            {" "}
            Require scanner clearance for
            product images
          </label>

          <p>
            When required, uploads stop if
            scanning is disabled. A configured
            scanner still checks images when
            unchecked. Releasing a quarantine
            hold requires a fresh upload and
            all applicable checks.
          </p>

          <button
            className={button}
            onClick={() => run(false)}
          >
            Check scanner with a sample
          </button>

          <textarea
            className={field + " w-full"}
            aria-label="Policy change reason"
            placeholder="Reason for change"
            maxLength={500}
            value={note}
            onChange={e =>
              write(e.target.value)
            }
          />

          <button
            className={button}
            disabled={
              !note.trim() ||
              Object.values(
                draft.limits
              ).some(
                n =>
                  !Number.isInteger(n) ||
                  n < 1 ||
                  n > 600
              )
            }
            onClick={() => run(true)}
          >
            Save policy
          </button>
        </fieldset>
      )}

      <p role="status">{msg}</p>
    </section>
  );
}

function Centre({
  user
}: {
  user: User;
}) {
  const [rows, list] =
    useState<Row[]>([]);

  const [next, more] =
    useState("");

  const [item, show] =
    useState<Detail>();

  const [note, write] =
    useState("");

  const [minutes, duration] =
    useState(15);

  const [message, say] =
    useState("Loading incidents…");

  const [busy, lock] =
    useState(false);

  useEffect(() => {
    let active = true;

    call(
      user,
      "incidents" + location.search
    )
      .then(d => {
        if (!active) return;

        if (d.id) {
          show(d);
        } else {
          list(d.rows);
          more(d.next);
        }

        say(
          d.rows?.length === 0
            ? "No recorded incidents on this page."
            : ""
        );
      })
      .catch(() => {
        if (active) {
          say(
            "Cannot load incidents. Check owner access and refresh."
          );
        }
      });

    return () => {
      active = false;
    };
  }, [user]);

  async function decide(action: string) {
    if (
      !item ||
      busy ||
      !note.trim()
    ) {
      return;
    }

    if (
      action === "restrict" &&
      !confirm(
        "Restrict " +
          item.actor +
          " for " +
          minutes +
          " minutes?"
      )
    ) {
      return;
    }

    lock(true);

    try {
      await call(
        user,
        "incidents" + location.search,
        {
          id: item.id,
          version: item.version,
          action,
          note,
          minutes
        }
      );

      location.reload();
    } catch {
      say(
        "Decision unconfirmed. Refresh and check the history before retrying."
      );
    }
  }

  return (
    <main className="glass-panel mx-auto max-w-5xl space-y-4 break-words p-6">
      <h1 className="gradient-text text-3xl font-bold">
        Security incidents
      </h1>

      {!item && (
        <Controls user={user} />
      )}

      <a
        href={home}
        className={link}
      >
        Latest incidents
      </a>

      <p role="status">
        {message}
      </p>

      {rows.map(r => (
        <p key={r.id}>
          <a
            className={link}
            href={
              home +
              "?id=" +
              encodeURIComponent(r.id)
            }
          >
            {r.level}
            {" · "}
            {r.feed}
            {" · "}
            {r.actor}
          </a>

          {" · "}
          {r.status}
          {" · "}
          {time(r.last)}
        </p>
      ))}

      {next && (
        <a
          className={link}
          href={
            home +
            "?after=" +
            encodeURIComponent(next)
          }
        >
          Next page
        </a>
      )}

      {item && (
        <>
          <h2 className="text-xl">
            {item.level}
            {" · "}
            {item.feed}
            {" · "}
            {item.status}
          </h2>

          <p>
            Account or worker
            {" · "}
            {item.actor}
          </p>

          <p>
            Peak count
            {" · "}
            {item.peak}
            {" · Last activity · "}
            {time(item.last)}
          </p>

          {item.until > 0 && (
            <p className="text-amber-200">
              Restricted until{" "}
              {time(item.until)}
              {" "}

              {item.related && (
                <a
                  className={link}
                  href={
                    home +
                    "?id=" +
                    encodeURIComponent(
                      item.related
                    )
                  }
                >
                  View responsible incident
                </a>
              )}
            </p>
          )}

          <textarea
            aria-label="Investigation note"
            className={field + " w-full"}
            maxLength={500}
            placeholder="Enter a reason. Omit passwords and private records."
            value={note}
            onChange={e =>
              write(e.target.value)
            }
          />

          {item.actions.includes(
            "restrict"
          ) && (
            <label>
              Customer API restriction duration{" "}

              <select
                className={field}
                value={minutes}
                onChange={e =>
                  duration(
                    Number(e.target.value)
                  )
                }
              >
                <option value={15}>
                  15 minutes
                </option>

                <option value={60}>
                  1 hour
                </option>

                <option value={1440}>
                  24 hours
                </option>
              </select>
            </label>
          )}

          <div className="flex flex-wrap gap-3">
            {item.actions.map(a => (
              <button
                className={button}
                key={a}
                disabled={
                  busy ||
                  !note.trim()
                }
                onClick={() =>
                  decide(a)
                }
              >
                {a === "note"
                  ? "Save note"
                  : a.replace("-", " ")}
              </button>
            ))}
          </div>

          <h2>
            Latest 30 decisions
          </h2>

          {item.events.map(e => (
            <p key={e.id}>
              {time(e.at)}
              {" · "}
              {e.by}
              {" · "}
              {e.action}

              {e.expires > 0 &&
                " until " +
                  time(e.expires)}

              {" · "}
              {e.note}
            </p>
          ))}
        </>
      )}
    </main>
  );
}

export default function Security() {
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

  return user
    ? (
        <Centre
          user={user}
          key={user.uid}
        />
      )
    : (
        <p>
          Sign in with the owner account.
        </p>
      );
}
