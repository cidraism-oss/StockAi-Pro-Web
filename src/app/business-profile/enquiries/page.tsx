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
  draft?: string;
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

  const [flags, change] =
    useState<Record<string, boolean>>({});

  const [revision, rev] =
    useState(-1);

  const [reason, explain] =
    useState("");

  const [dirty, edit] =
    useState(false);

  async function run(
    action:
      | "projects"
      | "list"
      | "update"
      | "save"
      | "draft",

    id = "",
    row?: Row,
    status?: string
  ) {
    if (
      busy ||
      (
        dirty &&
        action !== "save" &&
        !confirm("Discard unsaved permissions?")
      )
    ) {
      return;
    }

    lock(true);
    say("");

    try {
      const get = action === "projects";

      const res = await fetch(
        get
          ? "/api/portal/website-projects?after=" +
            encodeURIComponent(id)
          : "/api/portal/website-enquiries",

        {
          method: get ? "GET" : "POST",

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
                status,
                flags,
                revision,
                reason
              })
        }
      );

      if (res.status === 409) {
        return say(
          "Record changed elsewhere. Refresh the inbox."
        );
      }

      if (!res.ok) {
        throw Error();
      }

      const data = await res.json();

      if (get) {
        rev(-1);
        edit(false);
        explain("");

        list(data.projects);
        setMore(data.next);

        select(
          data.projects[0]?.job ?? ""
        );

        show([]);
        cursor("");

        if (!data.projects.length) {
          say("No Websites on this page.");
        }
      } else if (action === "list") {
        change(data.flags);
        rev(data.revision);
        edit(false);
        explain("");

        show(data.rows);
        cursor(data.next);

        if (!data.rows.length) {
          say(
            "No preview enquiries on this page."
          );
        }
      } else if (action === "save") {
        rev(data.revision);
        edit(false);
        explain("");

        say("Permissions saved.");
      } else if (
        action === "draft" &&
        row
      ) {
        show(
          rows.map(r =>
            r.id === id
              ? {
                  ...r,
                  draft: data.draft,
                  version: r.version + 1
                }
              : r
          )
        );

        say("Internal draft prepared.");
      } else if (row && status) {
        show(
          rows.map(r =>
            r.id === id
              ? {
                  ...r,
                  status,
                  version: r.version + 1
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
        onClick={() => run("projects")}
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
            disabled={dirty}
            aria-label="Website"
            value={job}
            onChange={e => {
              rev(-1);
              explain("");
              select(e.target.value);
              show([]);
              cursor("");
              say("");
            }}
          >
            {projects.map(p => (
              <option
                key={p.job}
                value={p.job}
              >
                {p.title} ·{" "}
                {p.test
                  ? "Test"
                  : "Live account"}{" "}
                · {p.job}
              </option>
            ))}
          </select>

          <button
            onClick={() => run("list")}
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
        {busy ? "Working…" : notice}
      </p>

      {revision >= 0 && (
        <details>
          <summary>
            Assistant permissions · version{" "}
            {revision}
          </summary>

          <p>
            Turning off the assistant also
            blocks workspace access through
            it and all new requests. Visitors
            must confirm each request.
            Drafts require your click.
          </p>

          {Object.entries({
            assistant:
              "Assistant answers and navigation",

            workspace:
              "Workspace shortcut",

            Quote:
              "Quote requests",

            Callback:
              "Callback requests",

            Enquiry:
              "General enquiries",

            drafts:
              "Allow internal drafts from saved quotes"
          }).map(([key, label]) => (
            <label
              className="block"
              key={key}
            >
              <input
                type="checkbox"
                checked={flags[key]}
                onChange={e => {
                  change({
                    ...flags,
                    [key]: e.target.checked
                  });

                  edit(true);
                }}
              />

              {" "}

              {label}
            </label>
          ))}

          <input
            className="block w-full bg-slate-900 p-2"
            placeholder="Reason for changing permissions"
            maxLength={200}
            value={reason}
            onChange={e =>
              explain(e.target.value)
            }
          />

          <button
            disabled={
              !dirty ||
              !reason.trim()
            }
            onClick={() => run("save")}
          >
            Save permissions
          </button>
        </details>
      )}

      {rows.map(r => (
        <details
          key={r.id}
          className="break-words border-t border-slate-600 py-3"
        >
          <summary>
            {r.data.kind} ·{" "}
            {r.data.name} ·{" "}
            {r.status} ·{" "}

            {new Date(
              r.created
            ).toLocaleString(
              "en-ZA",
              {
                timeZone:
                  "Africa/Johannesburg"
              }
            )}{" "}

            SAST
          </summary>

          <p>
            Reference · {r.id}
          </p>

          {Object.entries(r.data).map(
            ([k, v]) =>
              v && (
                <p
                  key={k}
                  className="whitespace-pre-wrap"
                >
                  {k} · {v}
                </p>
              )
          )}

          {r.draft ? (
            <p className="whitespace-pre-wrap">
              {r.draft}
            </p>
          ) : (
            flags.drafts &&
            r.data.kind === "Quote" &&
            [
              "New",
              "In progress"
            ].includes(r.status) && (
              <button
                disabled={dirty}
                className="block"
                onClick={() =>
                  run("draft", r.id, r)
                }
              >
                Prepare unpriced internal draft
              </button>
            )
          )}

          <label>
            Update status{" "}

            <select
              disabled={dirty}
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
              ].map(s => (
                <option key={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
        </details>
      ))}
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
    <main className="mx-auto max-w-4xl p-6 text-white">
      <h1 className="text-3xl">
        Preview enquiries
      </h1>

      <p className="my-4">
        Practice records only. Status changes
        do not send quotes or contact anyone.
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
