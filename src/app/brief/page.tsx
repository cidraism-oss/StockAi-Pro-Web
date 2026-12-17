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

type Source = {
  brief: string;

  draftVersion: number;

  analysis: string;

  options: {
    category: string;

    text: string;
  }[];

  followups: {
    question: string;

    answer: string;
  }[];

  conflicts: string[];

  feasibility: string[];
};

type Saved = {
  version: number;

  created: number;

  source: Source;

  choices: string[];

  scope: string;

  pending: string[];

  status: string;
};

type View = {
  latest: number;

  record?: Saved;

  source?: Source;

  key?: string;

  error?: string;
};

async function request(
  user: User,
  version = 0,
  body?: object
) {
  const res = await fetch(
    "/api/portal/brief" +

    (
      version
        ? "?version=" + version
        : ""
    ),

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

      body:
        body
          ? JSON.stringify(body)
          : undefined
    }
  );

  const data = await res.json();

  if (!res.ok) {
    throw Error(
      data.error ||
      "Please retry."
    );
  }

  return data;
}

function Brief({
  user
}: {
  user: User;
}) {
  const [view, show] =
    useState<View>({
      latest: 0
    });

  const [choices, choose] =
    useState<string[]>([]);

  const [note, write] =
    useState("");

  const [
    confirmed,
    confirmScope
  ] = useState(false);

  const [busy, lock] =
    useState(true);

  const [message, say] =
    useState("");

  const saved = view.record;

  const source =
    saved?.source ??
    view.source;

  function display(
    data: View
  ) {
    show(data);

    choose(
      data.record?.choices ??

      data.source?.options.map(
        () => ""
      ) ??

      []
    );

    write("");

    confirmScope(false);

    say(
      data.error ?? ""
    );
  }

  useEffect(() => {
    let active = true;

    request(user)
      .then(data => {
        if (active) {
          display(data);
        }
      })

      .catch(() => {
        if (active) {
          say(
            "Could not load the brief. Check sign-in and reload."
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

  async function load(
    version = 0,
    save = false
  ) {
    if (busy) return;

    if (
      !save &&

      !saved &&

      (
        note ||
        choices.some(Boolean) ||
        confirmed
      ) &&

      !window.confirm(
        "Leave without saving these choices?"
      )
    ) {
      return;
    }

    lock(true);

    say("");

    try {
      if (save) {
        const result =
          await request(
            user,

            0,

            {
              key: view.key,

              latest: view.latest,

              choices,

              note,

              confirmed
            }
          );

        version =
          result.version;
      }

      display(
        await request(
          user,
          version
        )
      );
    } catch (e) {
      say(
        e instanceof Error

          ? e.message

          : "Reload to check your version."
      );
    } finally {
      lock(false);
    }
  }

  return (
    <fieldset
      disabled={busy}
      className="space-y-5 break-words"
    >
      <div className="flex flex-wrap gap-5 text-cyan-200">
        <button
          onClick={() =>
            load()
          }
        >
          Reload saved interview
        </button>

        {!saved &&
          view.latest > 0 && (
            <button
              onClick={() =>
                load(view.latest)
              }
            >
              View latest version (
              {view.latest})
            </button>
          )}

        {saved &&
          saved.version > 1 && (
            <button
              onClick={() =>
                load(
                  saved.version - 1
                )
              }
            >
              Older
            </button>
          )}

        {saved &&
          saved.version < view.latest && (
            <button
              onClick={() =>
                load(
                  saved.version + 1
                )
              }
            >
              Newer
            </button>
          )}
      </div>

      {saved && (
        <>
          <h2 className="text-xl">
            Version {saved.version}
            {" · "}
            {saved.status}
          </h2>

          <p>
            {
              new Date(
                saved.created
              ).toLocaleString()
            }
          </p>

          <article className="whitespace-pre-wrap rounded-xl bg-slate-900 p-5">
            {saved.scope}
          </article>

          {!!saved.pending.length && (
            <div className="text-amber-200">
              <h3>
                Open decisions
              </h3>

              {saved.pending.map(
                (t, i) => (
                  <p key={i}>
                    {t}
                  </p>
                )
              )}
            </div>
          )}
        </>
      )}

      {source && (
        <>
          <details open={!saved}>
            <summary>
              Interview draft{" "}
              {source.draftVersion}
              {" · "}
              AI review{" "}
              {source.analysis}
            </summary>

            <p className="whitespace-pre-wrap py-4">
              {source.brief}
            </p>

            {source.followups.map(
              (q, i) => (
                <p key={i}>
                  {q.question}

                  {" — "}

                  {
                    q.answer ||
                    "Unanswered"
                  }
                </p>
              )
            )}
          </details>

          {source.feasibility.map(
            (t, i) => (
              <p key={i}>
                Feasibility · {t}
              </p>
            )
          )}

          {source.conflicts.map(
            (t, i) => (
              <p
                key={i}
                className="text-amber-200"
              >
                Conflict · {t}
              </p>
            )
          )}

          {source.options.map(
            (o, i) => (
              <label
                key={i}
                className="block rounded bg-slate-900 p-4"
              >
                {o.category}
                {" · "}
                {o.text}

                {saved ? (
                  <strong className="block text-cyan-200">
                    {choices[i]}
                  </strong>
                ) : (
                  <select
                    value={choices[i]}

                    className="mt-2 block rounded bg-slate-800 p-2"

                    onChange={e => {
                      choose(
                        choices.map(
                          (v, j) =>
                            i === j

                              ? e.target.value

                              : v
                        )
                      );

                      confirmScope(false);
                    }}
                  >
                    <option value="">
                      Choose an action
                    </option>

                    <option value="include">
                      Include
                    </option>

                    <option value="exclude">
                      Exclude suggestion
                    </option>

                    <option value="decide later">
                      Decide later
                    </option>
                  </select>
                )}
              </label>
            )
          )}

          {!saved && (
            <>
              <p>
                AI and voice are included.
                Excluding a suggestion leaves
                your original answers unchanged.
                Edit the interview to remove any
                existing requirement. Each new
                version replaces the previous
                selection for this interview.
              </p>

              <label className="block">
                Other decisions still open

                <textarea
                  className="mt-2 block w-full rounded bg-slate-900 p-3"

                  maxLength={1000}

                  value={note}

                  onChange={e => {
                    write(
                      e.target.value
                    );

                    confirmScope(false);
                  }}
                />
              </label>

              <label className="block">
                <input
                  type="checkbox"

                  checked={confirmed}

                  onChange={e =>
                    confirmScope(
                      e.target.checked
                    )
                  }
                />

                {" "}

                I confirm these saved answers,
                selections and open decisions.
              </label>

              <button
                className="rounded bg-cyan-300 px-5 py-3 text-black disabled:opacity-50"

                disabled={
                  !confirmed ||

                  choices.some(
                    c => !c
                  )
                }

                onClick={() =>
                  load(0, true)
                }
              >
                Save scope version
              </button>
            </>
          )}
        </>
      )}

      <p role="status">
        {
          busy
            ? "Loading…"
            : message
        }
      </p>
    </fieldset>
  );
}

export default function BriefPage() {
  const [user, setUser] =
    useState<User | null>();

  useEffect(() => {
    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,

        setUser
      );
    }

    setUser(null);
  }, []);

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-14 text-white">
      <Link
        href="/interview"
        className="text-cyan-200"
      >
        ← Interview and AI answers
      </Link>

      <h1 className="text-3xl font-semibold">
        Development brief
      </h1>

      <p>
        Saving a version does not create
        a quote, take payment or start
        development.
      </p>

      {user ? (
        <Brief
          key={user.uid}
          user={user}
        />
      ) : user === undefined ? (
        <p>
          Checking account…
        </p>
      ) : (
        <Link href="/signin">
          Sign in to review
        </Link>
      )}
    </main>
  );
}
