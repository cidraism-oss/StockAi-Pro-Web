"use client";

import Link from "next/link";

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

import {
  extract
} from "@/lib/businessDocuments";

type Project = {
  job: string;
  title: string;
  test: boolean;
};

type Entry = {
  kind: string;
  title: string;
  text: string;
};

type Row = {
  code: string;
  version: number;
  draft: Entry;
  approved: Entry | null;
};

const blank: Row = {
  code: "",

  version: 0,

  draft: {
    kind: "Product",

    title: "",

    text: ""
  },

  approved: null
};

const field =
  "block w-full rounded-xl bg-slate-900 p-3";

function Library({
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

  const [row, set] =
    useState(blank);

  const [dirty, mark] =
    useState(false);

  const [busy, lock] =
    useState(false);

  const [notice, say] =
    useState("");

  const [query, ask] =
    useState("");

  const [hits, results] =
    useState<string[]>([]);

  const [lines, importLines] =
    useState<string[]>([]);

  function pick(item: Row) {
    if (
      dirty &&

      !confirm(
        "Discard unsaved edits?"
      )
    ) {
      return false;
    }

    set(item);

    mark(false);

    say("");

    return true;
  }

  function reset(id: string) {
    if (!pick(blank)) {
      return;
    }

    select(id);

    show([]);

    cursor("");

    results([]);

    ask("");

    importLines([]);
  }

  function edit(
    values: Partial<Entry>
  ) {
    set({
      ...row,

      draft: {
        ...row.draft,

        ...values
      }
    });

    mark(true);

    say("Unsaved edits");
  }

  async function run(
    action: string,

    after = ""
  ) {
    if (busy) return;

    const projectsOnly =
      action === "projects";

    const confirmed =
      action === "approve" ||
      action === "withdraw";

    if (
      confirmed &&

      (
        dirty ||

        !confirm(
          action === "approve"
            ? "Approve this saved record for visitor answers?"

            : "Withdraw this record from search?"
        )
      )
    ) {
      return;
    }

    lock(true);

    say("");

    results([]);

    try {
      const token =
        await user.getIdToken();

      const res = await fetch(
        projectsOnly
          ? "/api/portal/website-projects?after=" +
            encodeURIComponent(after)

          : "/api/portal/business-library",

        {
          method:
            projectsOnly
              ? "GET"
              : "POST",

          cache: "no-store",

          headers: {
            Authorization:
              "Bearer " + token,

            "Content-Type":
              "application/json"
          },

          body: projectsOnly
            ? undefined

            : JSON.stringify({
                job,

                action,

                after,

                confirmed,

                code: row.code,

                version: row.version,

                question: query,

                ...(
                  action === "save"
                    ? row.draft
                    : {}
                )
              })
        }
      );

      const data =
        await res.json();

      if (!res.ok) {
        return say(
          data.error ||
          "Check your inputs and account access."
        );
      }

      if (projectsOnly) {
        if (
          dirty &&

          !confirm(
            "Discard unsaved edits?"
          )
        ) {
          return;
        }

        list(data.projects);

        setMore(data.next);

        select(
          data.projects[0]?.job ??
          ""
        );

        set(blank);

        mark(false);

        show([]);

        cursor("");

        importLines([]);

        ask("");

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
            "No records on this page."
          );
        }
      } else if (
        action === "search"
      ) {
        results(
          data.matches.map(
            (m: {
              text: string;
            }) => m.text
          )
        );

        say(
          data.limited
            ? "Partial search. Try a more specific code or phrase."

            : data.matches.length
              ? "Approved matches"

              : "No approved matches."
        );
      } else {
        set(data);

        mark(false);

        show(
          rows.map(
            r =>
              r.code === data.code
                ? data
                : r
          )
        );

        say(
          action === "save"
            ? "Draft saved. Refresh records to see new codes."

            : action === "approve"
              ? "Record approved."

              : "Approval withdrawn."
        );
      }
    } catch {
      say(
        "Request unconfirmed. Refresh records before retrying."
      );
    } finally {
      lock(false);
    }
  }

  async function read(
    file: File
  ) {
    lock(true);

    importLines([]);

    say("");

    try {
      importLines(
        (
          await extract(file)
        ).map(r => r.text)
      );
    } catch {
      say(
        "Could not read this file. Use a text PDF, UTF-8 CSV or TXT."
      );
    } finally {
      lock(false);
    }
  }

  const {
    draft,
    approved
  } = row;

  return (
    <fieldset
      disabled={busy}

      className="glass-panel my-6 space-y-4 p-6"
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
          className="ml-5"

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
            aria-label="Website"

            className={field}

            value={job}

            onChange={e =>
              reset(e.target.value)
            }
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
                    : "Live"}

                  {" · "}

                  {p.job}
                </option>
              )
            )}
          </select>

          <div
            className="flex flex-wrap gap-5 text-cyan-200"
          >
            <button
              onClick={() =>
                run("list")
              }
            >
              Refresh records
            </button>

            {next && (
              <button
                onClick={() =>
                  run("list", next)
                }
              >
                Next records
              </button>
            )}

            <button
              onClick={() =>
                pick(blank)
              }
            >
              New record
            </button>
          </div>

          {rows.map(
            r => (
              <button
                key={r.code}

                className="block text-left"

                onClick={() =>
                  pick(r)
                }
              >
                {r.code}

                {" · "}

                {r.draft.title}

                {" · "}

                {r.approved
                  ? "Has approved copy"
                  : "Draft only"}
              </button>
            )
          )}

          <label
            className="block"
          >
            Unique code or SKU

            <input
              className={field}

              disabled={
                !!row.version
              }

              value={row.code}

              maxLength={64}

              onChange={e => {
                set({
                  ...row,

                  code:
                    e.target.value
                      .toUpperCase()
                });

                mark(true);
              }}
            />
          </label>

          <select
            className={field}

            aria-label="Category"

            value={draft.kind}

            onChange={e =>
              edit({
                kind:
                  e.target.value
              })
            }
          >
            {[
              "Product",
              "Service",
              "Policy",
              "FAQ"
            ].map(
              k => (
                <option key={k}>
                  {k}
                </option>
              )
            )}
          </select>

          <label
            className="block"
          >
            Title or question

            <input
              className={field}

              maxLength={160}

              value={draft.title}

              onChange={e =>
                edit({
                  title:
                    e.target.value
                })
              }
            />
          </label>

          <label
            className="block"
          >
            Optional source document

            <input
              className="block"

              type="file"

              accept=".pdf,.csv,.txt"

              onChange={e => {
                const f =
                  e.target.files?.[0];

                e.target.value = "";

                if (f) {
                  void read(f);
                }
              }}
            />
          </label>

          {lines.length > 0 && (
            <select
              className={field}

              value=""

              aria-label="Append excerpt"

              onChange={e => {
                const value = [
                  draft.text,

                  lines[
                    Number(
                      e.target.value
                    )
                  ]
                ]
                  .filter(Boolean)
                  .join("\n");

                if (
                  value.length > 4000
                ) {
                  return say(
                    "Excerpt exceeds the record limit."
                  );
                }

                edit({
                  text: value
                });
              }}
            >
              <option
                value=""

                disabled
              >
                Append a document excerpt
              </option>

              {lines.map(
                (t, i) => (
                  <option
                    key={i}

                    value={i}
                  >
                    {t.slice(0, 100)}
                  </option>
                )
              )}
            </select>
          )}

          <label
            className="block"
          >
            Public details or answer

            <textarea
              className={field}

              rows={6}

              maxLength={4000}

              value={draft.text}

              onChange={e =>
                edit({
                  text:
                    e.target.value
                })
              }
            />
          </label>

          {approved && (
            <p
              className="whitespace-pre-wrap break-words"
            >
              Approved · {approved.kind}

              {" · "}

              {approved.title}

              {" · "}

              {approved.text}
            </p>
          )}

          <div
            className="flex flex-wrap gap-5 text-cyan-200"
          >
            <button
              disabled={
                !dirty ||

                !/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(
                  row.code
                ) ||

                !draft.title.trim() ||

                !draft.text.trim()
              }

              onClick={() =>
                run("save")
              }
            >
              Save draft
            </button>

            <button
              disabled={
                dirty ||
                !row.version
              }

              onClick={() =>
                run("approve")
              }
            >
              Approve saved record
            </button>

            {approved && (
              <button
                disabled={dirty}

                onClick={() =>
                  run("withdraw")
                }
              >
                Withdraw approval
              </button>
            )}
          </div>

          <input
            className={field}

            placeholder="Search approved facts"

            aria-label="Search approved facts"

            value={query}

            maxLength={500}

            onChange={e => {
              ask(e.target.value);

              results([]);
            }}
          />

          <button
            disabled={!query.trim()}

            onClick={() =>
              run("search")
            }
          >
            Search library and profile
          </button>
        </>
      )}

      <p role="status">
        {busy
          ? "Working…"
          : notice}
      </p>

      {hits.map(
        (t, i) => (
          <p
            className="whitespace-pre-wrap break-words"

            key={i}
          >
            {t}
          </p>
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
      <Link href="/customer-portal">
        ← Customer portal
      </Link>

      <h1
        className="my-5 text-3xl"
      >
        Business knowledge library
      </h1>

      <p>
        Save your business profile first.
        Use public information only.
        Codes accept letters, numbers,
        underscores and hyphens, starting
        with a letter or number.
      </p>

      {user ? (
        <Library
          key={user.uid}

          user={user}
        />
      ) : (
        <Link href="/signin">
          Sign in
        </Link>
      )}
    </main>
  );
}
