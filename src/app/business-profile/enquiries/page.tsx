"use client";

import {
  useState,
  useEffect
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

type Project = {
  job: string;
  title: string;
  test: boolean;
};

type Row = {
  id: string;

  created: number;

  version: number;

  status: string;

  data: Record<string, string>;
};

function Inbox({
  user
}: {
  user: User;
}) {
  const [projects, list] =
    useState<Project[]>([]);

  const [more, setMore] =
    useState("");

  const [job, select] =
    useState("");

  const [rows, show] =
    useState<Row[]>([]);

  const [next, cursor] =
    useState("");

  const [busy, lock] =
    useState(false);

  const [notice, say] =
    useState("");

  async function run(
    action:
      | "projects"
      | "list"
      | "update",

    id = "",

    row?: Row,

    status?: string
  ) {
    if (busy) return;

    lock(true);

    say("");

    try {
      const get =
        action === "projects";

      const res = await fetch(
        get
          ? "/api/portal/website-projects?after=" +
            encodeURIComponent(id)

          : "/api/portal/website-enquiries",

        {
          method:
            get ? "GET" : "POST",

          cache: "no-store",

          headers: {
            Authorization:
              "Bearer " +
              await user.getIdToken(),

            "Content-Type":
              "application/json"
          },

          body: get
            ? undefined

            : JSON.stringify({
                job,

                action,

                id,

                version: row?.version,

                status
              })
        }
      );

      if (res.status === 409) {
        return say(
          "Status changed elsewhere. Refresh the inbox."
        );
      }

      if (!res.ok) {
        throw Error();
      }

      const data =
        await res.json();

      if (get) {
        list(data.projects);

        setMore(data.next);

        select(
          data.projects[0]?.job ??
          ""
        );

        show([]);

        cursor("");

        if (!data.projects.length) {
          say(
            "No Websites on this page."
          );
        }
      } else if (
        action === "list"
      ) {
        show(data.rows);

        cursor(data.next);

        if (!data.rows.length) {
          say(
            "No preview enquiries on this page."
          );
        }
      } else if (
        row && status
      ) {
        show(
          rows.map(
            r =>
              r.id === id
                ? {
                    ...r,

                    status,

                    version:
                      r.version + 1
                  }
                : r
          )
        );

        say("Status updated.");
      }
    } catch {
      say(
        "Request unconfirmed. Reload the inbox before retrying."
      );
    } finally {
      lock(false);
    }
  }

  return (
    <fieldset
      disabled={busy}

      className="glass-panel space-y-5 p-6"
    >
      <button
        onClick={() =>
          run("projects")
        }
      >
        Load Websites
      </button>

      {more && (
        <button
          className="ml-4"

          onClick={() =>
            run("projects", more)
          }
        >
          Next Websites
        </button>
      )}

      {job && (
        <>
          <select
            className="block w-full bg-slate-900 p-3"

            aria-label="Website"

            value={job}

            onChange={e => {
              select(e.target.value);

              show([]);

              cursor("");

              say("");
            }}
          >
            {projects.map(
              p => (
                <option
                  key={p.job}

                  value={p.job}
                >
                  {p.title}

                  {" · "}

                  {p.test
                    ? "Test"
                    : "Live account"}

                  {" · "}

                  {p.job}
                </option>
              )
            )}
          </select>

          <button
            onClick={() =>
              run("list")
            }
          >
            Refresh inbox
          </button>

          {next && (
            <button
              className="ml-4"

              onClick={() =>
                run("list", next)
              }
            >
              Older enquiries
            </button>
          )}
        </>
      )}

      <p role="status">
        {busy
          ? "Working…"
          : notice}
      </p>

      {rows.map(
        r => (
          <details
            key={r.id}

            className="break-words border-t border-slate-600 py-3"
          >
            <summary>
              {r.data.kind}

              {" · "}

              {r.data.name}

              {" · "}

              {r.status}

              {" · "}

              {new Date(
                r.created
              ).toLocaleString(
                "en-ZA",

                {
                  timeZone:
                    "Africa/Johannesburg"
                }
              )}

              {" "}SAST
            </summary>

            <p>
              Reference · {r.id}
            </p>

            {Object.entries(
              r.data
            ).map(
              ([k, v]) =>
                v && (
                  <p
                    key={k}

                    className="whitespace-pre-wrap break-words"
                  >
                    {k}

                    {" · "}

                    {v}
                  </p>
                )
            )}

            <label>
              Update status

              {" "}

              <select
                className="bg-slate-900 p-2"

                value={r.status}

                onChange={e =>
                  run(
                    "update",

                    r.id,

                    r,

                    e.target.value
                  )
                }
              >
                {[
                  "New",

                  "In progress",

                  "Quoted",

                  "Closed"
                ].map(
                  s => (
                    <option key={s}>
                      {s}
                    </option>
                  )
                )}
              </select>
            </label>
          </details>
        )
      )}
    </fieldset>
  );
}

export default function Page() {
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
    <main
      className="mx-auto max-w-4xl p-6 text-white"
    >
      <h1
        className="text-3xl"
      >
        Preview enquiries
      </h1>

      <p className="my-4">
        Practice records only.
        Status changes do not send
        quotes or contact anyone.
      </p>

      {user ? (
        <Inbox
          key={user.uid}

          user={user}
        />
      ) : (
        <a href="/signin">
          Sign in
        </a>
      )}
    </main>
  );
}
