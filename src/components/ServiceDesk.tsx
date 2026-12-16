"use client";

import {
  useEffect,
  useState,
  type FormEvent
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "../lib/clientAuth";

import {
  useLanguage
} from "../i18n/Language";

type Row = {
  path: string;

  version: string;

  status: string;

  message: string;

  created: number | null;

  contact?: string;

  priority?: string;

  follow?: string;

  end?: number | null;
};

type Entry = {
  action: string;

  body: string;

  at: number;

  actor: string;
};

async function call(
  user: User,
  body: object
) {
  const res = await fetch(
    "/api/support",

    {
      method: "POST",

      cache: "no-store",

      headers: {
        "Content-Type":
          "application/json",

        Authorization:
          "Bearer " +
          (await user.getIdToken())
      },

      body: JSON.stringify(body)
    }
  );

  if (!res.ok) throw Error();

  return res.json();
}

export default function ServiceDesk({
  admin = false
}: {
  admin?: boolean;
}) {
  const { locale, t } =
    useLanguage();

  const [kind, choose] =
    useState("tickets");

  const [rows, setRows] =
    useState<Row[]>([]);

  const [next, setNext] =
    useState("");

  const [current, select] =
    useState<Row | null>(null);

  const [history, setHistory] =
    useState<Entry[]>([]);

  const [owner, setOwner] =
    useState("");

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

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

    return onAuthStateChanged(
      auth,

      user => {
        setOwner(user?.uid ?? "");

        setRows([]);

        setHistory([]);

        select(null);

        setNext("");

        say(
          user
            ? ""
            : "Sign in to continue."
        );
      }
    );
  }, []);

  async function run(
    section: string,

    after = "",

    row?: Row,

    change?: object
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

    lock(true);

    say("");

    try {
      if (row && !change) {
        const result = await call(
          user,

          {
            kind: section,

            path: row.path,

            action: "history"
          }
        );

        if (
          clientAuth()?.currentUser !==
          user
        ) {
          return;
        }

        select(row);

        setHistory(result.history);
      } else {
        if (change && row) {
          await call(user, {
            kind: section,

            path: row.path,

            version: row.version,

            ...change
          });
        }

        const result = await call(
          user,

          {
            kind: section,

            action: "list",

            after
          }
        );

        if (
          clientAuth()?.currentUser !==
          user
        ) {
          return;
        }

        choose(section);

        select(null);

        setRows(result.rows);

        setNext(result.next);

        say(
          change
            ? "Saved."
            : result.rows.length
              ? ""
              : "No records found."
        );
      }
    } catch {
      say(
        "Request not confirmed. Reload the list before retrying."
      );
    } finally {
      lock(false);
    }
  }

  function save(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    const action = (
      e.nativeEvent as SubmitEvent
    ).submitter?.getAttribute(
      "value"
    );

    const fields =
      Object.fromEntries(
        new FormData(
          e.currentTarget
        )
      );

    if (
      !current ||
      !action ||
      !String(fields.body).trim()
    ) {
      return;
    }

    if (
      action === "reply" &&
      !confirm(
        "Publish this message to the customer portal?"
      )
    ) {
      return;
    }

    if (
      action === "revoke" &&
      !confirm(
        "Revoke this demonstration?"
      )
    ) {
      return;
    }

    void run(
      kind,
      "",
      current,

      {
        ...fields,
        action
      }
    );
  }

  const btn =
    "rounded-xl border border-cyan-300/40 px-4 py-2 text-cyan-200";

  const input =
    "rounded-xl bg-slate-950 p-3";

  const ticket = kind === "tickets";

  return (
    <section className="mx-auto max-w-5xl space-y-4 p-5">
      <h2 className="text-2xl font-bold">
        {admin
          ? "Support and demos"
          : "Support replies"}
      </h2>

      <p role="status">
        {busy
          ? t("loading")
          : message}
      </p>

      <fieldset
        disabled={busy || !owner}
        className="min-w-0 space-y-4"
      >
        <nav className="flex flex-wrap gap-3">
          {(
            admin
              ? [
                  "tickets",
                  "enquiries",
                  "demos"
                ]
              : ["tickets"]
          ).map(k => (
            <button
              key={k}

              className={btn}

              onClick={() => run(k)}
            >
              {admin
                ? "Load " + k
                : "View my tickets"}
            </button>
          ))}
        </nav>

        {!current ? (
          <>
            {rows.map(r => (
              <button
                key={r.path}

                className="glass-panel block w-full break-words p-4 text-left"

                onClick={() =>
                  run(kind, "", r)
                }
              >
                {r.contact ||
                  r.path
                    .split("/")
                    .pop()}

                {" "}· {r.status}

                {" "}·{" "}

                {r.created
                  ? time(r.created)
                  : "—"}

                <br />

                {r.message.slice(
                  0,
                  150
                )}

                {" "}

                {r.priority}

                {" "}

                {r.follow}

                {r.end && (
                  <span>
                    {" "}·{" "}

                    {r.end <= Date.now()
                      ? "Expired"
                      : "Expires"}

                    {" "}

                    {time(r.end)}
                  </span>
                )}
              </button>
            ))}

            {next && (
              <button
                className={btn}

                onClick={() =>
                  run(kind, next)
                }
              >
                Next 20 →
              </button>
            )}
          </>
        ) : (
          <article className="glass-panel space-y-4 break-words p-5">
            <button
              className={btn}

              onClick={() =>
                select(null)
              }
            >
              ← Back
            </button>

            <p>
              {current.contact}

              {" "}· {current.status}

              {" "}· {current.path}
            </p>

            <p className="whitespace-pre-wrap">
              {current.message}
            </p>

            {kind === "demos" && (
              <p>
                Deadline ·{" "}

                {current.end
                  ? time(current.end)
                  : "Unknown"}

                {" "}SAST
              </p>
            )}

            {admin && (
              <form
                onSubmit={save}

                className="space-y-4"
              >
                <label>
                  Reply text or private
                  note / reason

                  <textarea
                    name="body"

                    required

                    maxLength={2000}

                    rows={4}

                    className={
                      input +
                      " block w-full"
                    }
                  />
                </label>

                <div className="flex flex-wrap gap-3">
                  <button
                    className={btn}

                    value="note"
                  >
                    Save private note
                  </button>

                  {ticket ? (
                    <>
                      <button
                        className={btn}

                        value="reply"
                      >
                        Publish reply
                      </button>

                      <select
                        className={input}

                        aria-label="Status"

                        name="status"

                        defaultValue={
                          current.status
                        }
                      >
                        {[
                          "open",
                          "in progress",
                          "answered",
                          "closed"
                        ].map(s => (
                          <option key={s}>
                            {s}
                          </option>
                        ))}
                      </select>

                      <select
                        className={input}

                        aria-label="Priority"

                        name="priority"

                        defaultValue={
                          current.priority ||
                          "normal"
                        }
                      >
                        {[
                          "normal",
                          "high",
                          "urgent"
                        ].map(s => (
                          <option key={s}>
                            {s}
                          </option>
                        ))}
                      </select>

                      <button
                        className={btn}

                        value="manage"
                      >
                        Save status and priority
                      </button>
                    </>
                  ) : (
                    <>
                      <select
                        className={input}

                        aria-label="Sales follow-up"

                        name="follow"

                        defaultValue={
                          current.follow ||
                          "pending"
                        }
                      >
                        {[
                          "pending",
                          "contacted",
                          "interested",
                          "converted",
                          "closed"
                        ].map(s => (
                          <option key={s}>
                            {s}
                          </option>
                        ))}
                      </select>

                      <button
                        className={btn}

                        value="follow"
                      >
                        Save follow-up
                      </button>

                      {kind === "demos" && (
                        <>
                          {current.end &&
                            current.end >
                              Date.now() && (
                              <button
                                className={btn}

                                value="extend"
                              >
                                Add 15 minutes
                              </button>
                            )}

                          {current.status !==
                            "REVOKED" && (
                            <button
                              className={btn}

                              value="revoke"
                            >
                              Revoke demo
                            </button>
                          )}
                        </>
                      )}
                    </>
                  )}
                </div>
              </form>
            )}

            <h3>
              {admin
                ? "Latest 30 actions"
                : "Latest 30 replies"}
            </h3>

            {!history.length && (
              <p>No entries yet.</p>
            )}

            {history.map((h, i) => (
              <div
                key={i}

                className="border-t border-white/20 pt-3"
              >
                <p>
                  {time(h.at)}

                  {" "}· {h.action}

                  {" "}

                  {h.actor}
                </p>

                <p className="whitespace-pre-wrap">
                  {h.body}
                </p>
              </div>
            ))}
          </article>
        )}
      </fieldset>
    </section>
  );
}
