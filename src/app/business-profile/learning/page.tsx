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
  LearningRecord
} from "@/lib/assistantLearning";

type Project = {
  job: string;
  title: string;
  test: boolean;
};

type Row = Omit<
  LearningRecord,
  "scope" | "visibility" | "centralSharing"
> & {
  id: string;
  preview: boolean;
};

type Results = {
  rows: Row[];

  next: string;

  pageSummary: {
    total: number;

    pending: number;

    helpfulPercentage: number;

    knowledgeGaps: {
      question: string;
      occurrences: number;
    }[];
  };
};

const field =
  "block w-full rounded-lg bg-slate-900 p-3 text-white";

const button =
  "rounded-lg border border-cyan-500 px-4 py-2 text-cyan-100 disabled:opacity-50";

function Dashboard({
  user
}: {
  user: User;
}) {
  const [projects, setProjects] =
    useState<Project[]>([]);

  const [more, setMore] =
    useState("");

  const [job, select] =
    useState("");

  const [page, show] =
    useState<Results | null>(null);

  const [cursor, remember] =
    useState("");

  const [row, open] =
    useState<Row | null>(null);

  const [action, choose] =
    useState("reviewed");

  const [reason, explain] =
    useState("");

  const [correction, write] =
    useState("");

  const [preview, enable] =
    useState(false);

  const [busy, lock] =
    useState(false);

  const [notice, say] =
    useState("");

  async function run(
    task: "projects" | "list" | "save",
    after = ""
  ) {
    if (busy) return;

    if (
      task === "save" &&
      (
        !row ||
        !reason.trim() ||
        (
          action === "approved" &&
          !correction.trim()
        )
      )
    ) {
      return;
    }

    lock(true);

    say("");

    let saved = false;

    try {
      const headers = {
        Authorization:
          "Bearer " +
          await user.getIdToken(),

        "Content-Type":
          "application/json"
      };

      if (task === "projects") {
        const res = await fetch(
          "/api/portal/website-projects?after=" +
            encodeURIComponent(after),

          {
            headers,
            cache: "no-store"
          }
        );

        if (!res.ok) {
          throw Error();
        }

        const data = await res.json();

        setProjects(data.projects);

        setMore(data.next);

        select(
          data.projects[0]?.job ?? ""
        );

        show(null);

        if (!data.projects.length) {
          say(
            "No eligible Websites on this page."
          );
        }

        return;
      }

      const post = (body: object) =>
        fetch(
          "/api/portal/assistant-learning",

          {
            method: "POST",

            headers,

            cache: "no-store",

            body: JSON.stringify({
              job,

              ...body
            })
          }
        );

      if (
        task === "save" &&
        row
      ) {
        const res = await post({
          action,

          id: row.id,

          version: row.version,

          reason:
            reason.trim(),

          preview:
            action === "approved" &&
            preview,

          correction:
            action === "approved"
              ? correction.trim()
              : ""
        });

        if (res.status === 409) {
          const conflict =
            await res.json();

          return say(
            conflict.conflict === "other"
              ? "Another record already supplies this answer. Disable it there first."

              : "Another review changed this record. Cancel and refresh."
          );
        }

        if (res.status === 422) {
          return say(
            "Restricted content. Check your correction and reason."
          );
        }

        if (!res.ok) {
          throw Error();
        }

        saved = true;

        open(null);

        show(null);

        after = cursor;
      }

      const res = await post({
        action: "list",

        after
      });

      if (!res.ok) {
        throw Error();
      }

      const data: Results =
        await res.json();

      show(data);

      remember(after);

      if (saved) {
        say("Review saved.");
      } else if (!data.rows.length) {
        say(
          "No feedback on this page."
        );
      }
    } catch {
      say(
        saved
          ? "Review saved. Refresh to reload the list."

          : task === "save"
            ? "Save unconfirmed. Cancel and refresh before retrying."

            : "Could not load records. Check your sign-in and try again."
      );
    } finally {
      lock(false);
    }
  }

  const stats =
    page?.pageSummary;

  return (
    <fieldset
      disabled={busy}
      className="glass-panel min-w-0 space-y-5 p-5"
    >
      <fieldset
        disabled={!!row || busy}
        className="flex min-w-0 flex-wrap gap-3"
      >
        <button
          className={button}
          onClick={() => run("projects")}
        >
          Load Websites
        </button>

        {more && (
          <button
            className={button}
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
              onChange={e => {
                select(e.target.value);

                show(null);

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
              className={button}
              onClick={() => run("list")}
            >
              Refresh latest feedback
            </button>

            {page?.next && (
              <button
                className={button}
                onClick={() =>
                  run("list", page.next)
                }
              >
                Older feedback
              </button>
            )}
          </>
        )}
      </fieldset>

      <p
        role="status"
        className="text-cyan-200"
      >
        {busy ? "Working…" : notice}
      </p>

      {stats && stats.total > 0 && (
        <>
          <h2 className="text-xl">
            Feedback on this page
          </h2>

          <div className="grid grid-cols-3 gap-2">
            {Object.entries({
              Responses:
                stats.total,

              Pending:
                stats.pending,

              Helpful:
                stats.helpfulPercentage + "%"
            }).map(([label, value]) => (
              <div
                key={label}
                className="rounded-lg bg-slate-900 p-2 text-center"
              >
                <strong className="block text-2xl text-cyan-200">
                  {value}
                </strong>

                {label}
              </div>
            ))}
          </div>

          <details>
            <summary>
              Unresolved questions on this page
              {" "}({stats.knowledgeGaps.length})
            </summary>

            {stats.knowledgeGaps.map(g => (
              <p
                key={g.question}
                className="break-words py-1"
              >
                {g.occurrences} × {g.question}
              </p>
            ))}
          </details>
        </>
      )}

      {page?.rows.map(r => (
        <article
          key={r.id}
          className="space-y-3 break-words border-t border-slate-600 pt-4"
        >
          <p className="text-sm capitalize text-cyan-200">
            {r.rating} ·{" "}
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
          </p>

          <h3 className="text-lg font-semibold">
            {r.question}
          </h3>

          <p className="whitespace-pre-wrap">
            Assistant ·{" "}
            {r.answer || "No answer"}
          </p>

          {r.comment && (
            <p>
              Visitor · {r.comment}
            </p>
          )}

          {r.correction && (
            <p className="whitespace-pre-wrap">
              Approved correction ·{" "}
              {r.correction}
            </p>
          )}

          {r.preview && (
            <p className="text-cyan-200">
              Enabled for this Website preview
            </p>
          )}

          {row?.id === r.id ? (
            <form
              className="space-y-3"
              onSubmit={e => {
                e.preventDefault();

                void run("save");
              }}
            >
              <label>
                Decision

                <select
                  className={field}
                  value={action}
                  onChange={e => {
                    choose(e.target.value);

                    enable(false);
                  }}
                >
                  <option value="reviewed">
                    Mark reviewed
                  </option>

                  <option value="approved">
                    Approve correction
                  </option>

                  <option value="rejected">
                    Reject feedback
                  </option>
                </select>
              </label>

              {action === "approved" ? (
                <>
                  <label>
                    Correct answer

                    <textarea
                      className={field}
                      required
                      maxLength={4000}
                      rows={5}
                      value={correction}
                      onChange={e =>
                        write(e.target.value)
                      }
                    />
                  </label>

                  <label className="block">
                    <input
                      type="checkbox"
                      checked={preview}
                      onChange={e =>
                        enable(e.target.checked)
                      }
                    />

                    {" "}

                    Use this answer in this
                    Website preview. Only include
                    information suitable for
                    every preview visitor.
                  </label>
                </>
              ) : (
                r.correction && (
                  <p className="text-amber-300">
                    Saving this decision clears
                    the current correction.
                    Its audit history remains.
                  </p>
                )
              )}

              <label>
                Reason for decision

                <textarea
                  className={field}
                  required
                  maxLength={500}
                  value={reason}
                  onChange={e =>
                    explain(e.target.value)
                  }
                />
              </label>

              <button
                className={button}
                disabled={
                  !reason.trim() ||
                  (
                    action === "approved" &&
                    !correction.trim()
                  )
                }
              >
                Save review
              </button>

              <button
                type="button"
                className="ml-4"
                onClick={() => {
                  open(null);

                  say("");
                }}
              >
                Cancel
              </button>
            </form>
          ) : (
            <button
              className={button}
              disabled={!!row}
              onClick={() => {
                enable(
                  r.preview === true
                );

                open(r);

                choose(
                  r.correction
                    ? "approved"
                    : "reviewed"
                );

                explain("");

                write(r.correction);

                say("");
              }}
            >
              Review feedback
            </button>
          )}
        </article>
      ))}
    </fieldset>
  );
}

export default function Page() {
  const [user, set] =
    useState<User | null>();

  const [error, fail] =
    useState("");

  useEffect(() => {
    const auth = clientAuth();

    if (!auth) {
      fail(
        "Sign-in is not configured."
      );

      return;
    }

    return onAuthStateChanged(
      auth,

      set,

      () =>
        fail(
          "Could not verify your sign-in."
        )
    );
  }, []);

  return (
    <main className="mx-auto max-w-4xl p-6 text-white">
      <h1 className="text-3xl">
        Assistant learning
      </h1>

      <p className="my-4">
        Corrections stay private unless enabled
        for preview. Use complete questions.
        Matching preserves case and punctuation.
        Product follow-ups use the product record.
        Clear the checkbox and save to withdraw
        an answer. No sharing across customers.
      </p>

      {error || (
        user === undefined
          ? "Checking sign-in…"

          : user
            ? (
              <Dashboard
                key={user.uid}
                user={user}
              />
            )

            : (
              <a href="/signin">
                Sign in
              </a>
            )
      )}
    </main>
  );
}
