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

import CoreVoice from "@/components/CoreVoice";

import {
  clientAuth
} from "@/lib/clientAuth";

import {
  engines,
  sectors,
  groups,
  limit,
  prompts,
  suggest,
  review,
  type Answers,
  type Key
} from "@/lib/interview";

async function request(
  user: User,
  body?: object
) {
  const res = await fetch(
    "/api/portal/interview",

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
      data.error
    );
  }

  return data;
}

function Draft({
  user
}: {
  user: User;
}) {
  const [a, set] =
    useState<Answers>({});

  const [version, setVersion] =
    useState(-1);

  const [step, go] =
    useState(0);

  const [busy, saving] =
    useState(false);

  const [listening, listen] =
    useState(false);

  const [notice, say] =
    useState("Loading draft…");

  useEffect(() => {
    let active = true;

    request(user)
      .then(data => {
        if (!active) return;

        set(data.answers);

        setVersion(
          data.version
        );

        const pages = groups(
          data.answers
        );

        const first =
          pages.findIndex(
            group =>
              group.some(
                k => !data.answers[k]
              )
          );

        go(
          first < 0
            ? pages.length
            : first
        );

        say(
          data.version
            ? "Saved draft loaded."
            : ""
        );
      })
      .catch(() => {
        if (active) {
          say(
            "Could not load your draft. Check your account and reload."
          );
        }
      });

    return () => {
      active = false;
    };
  }, [user]);

  const pages = groups(a);

  const questions = prompts(a);

  const group = pages[step];

  const locked =
    busy || listening;

  const tooLong =
    group?.some(
      k =>
        (
          a[k]?.length ?? 0
        ) > limit(k)
    );

  function edit(
    k: Key,
    value: string
  ) {
    const next = {
      ...a,

      [k]: value
    };

    if (
      k === "sector" &&
      a.sector !== value
    ) {
      delete next.industry;
    }

    if (
      k === "engine" &&
      a.engine !== value
    ) {
      delete next.product;
    }

    set(next);

    say(
      "Unsaved changes."
    );
  }

  async function save(
    advance: boolean
  ) {
    if (locked || tooLong) {
      return;
    }

    if (
      advance &&

      group.some(
        k => !a[k]?.trim()
      )
    ) {
      return say(
        "Answer each question to continue."
      );
    }

    saving(true);

    try {
      const answers =
        Object.fromEntries(
          pages
            .flat()
            .map(
              k => [
                k,
                a[k]
              ]
            )
        );

      const data = await request(
        user,

        {
          answers,

          version
        }
      );

      setVersion(
        data.version
      );

      say(
        "Draft saved."
      );

      if (advance) {
        go(step + 1);
      }
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Save failed. Retry."
      );
    } finally {
      saving(false);
    }
  }

  if (version < 0) {
    return (
      <p>
        {notice}
      </p>
    );
  }

  return (
    <>
      <h2 className="text-xl text-cyan-200">
        {
          [
            "1 · Your idea",

            "2 · Daily operations",

            "3 · Connections and AI",

            "4 · Follow-up questions",

            "Review your brief"
          ][step]
        }
      </h2>

      {step === 0 && !busy && (
        <CoreVoice
          draft={
            a.brief ?? ""
          }

          listening={
            listening
          }

          setListening={
            listen
          }

          append={words =>
            edit(
              "brief",

              [
                a.brief,

                words
              ]
                .filter(Boolean)
                .join(" ")
            )
          }
        />
      )}

      {step === 3 && (
        <p>
          Enter None where a feature
          is unnecessary. Mark undecided
          items as Unsure.
        </p>
      )}

      <fieldset
        disabled={locked}
        className="space-y-5"
      >
        {step === 0 && (
          <button
            type="button"

            className="text-cyan-200 underline"

            onClick={() => {
              const s = suggest(
                a.brief ?? ""
              );

              set({
                ...a,

                engine:
                  a.engine ||
                  s.engine,

                sector:
                  a.sector ||
                  s.sector
              });

              say(
                "Check the selections below. Choose any missing options and save."
              );
            }}
          >
            Suggest product and industry
            from my description
          </button>
        )}

        {group ? (
          group.map(k => {
            const options =
              k === "engine"

                ? engines

                : k === "sector"

                  ? sectors

                  : null;

            return (
              <label
                key={k}
                className="block"
              >
                {questions[k]}

                {options ? (
                  <select
                    value={
                      a[k] ?? ""
                    }

                    onChange={e =>
                      edit(
                        k,

                        e.target.value
                      )
                    }

                    className="mt-2 block w-full rounded bg-slate-900 p-3"
                  >
                    <option value="">
                      Choose one
                    </option>

                    {Object.entries(
                      options
                    ).map(
                      ([
                        key,
                        name
                      ]) => (
                        <option
                          key={key}
                          value={key}
                        >
                          {name}
                        </option>
                      )
                    )}
                  </select>
                ) : (
                  <>
                    <textarea
                      rows={
                        k === "brief"
                          ? 5
                          : 3
                      }

                      value={
                        a[k] ?? ""
                      }

                      className="mt-2 block w-full rounded bg-slate-900 p-3"

                      onChange={e =>
                        edit(
                          k,

                          e.target.value
                        )
                      }
                    />

                    <small>
                      {a[k]?.length ?? 0}
                      /
                      {limit(k)}
                    </small>
                  </>
                )}
              </label>
            );
          })
        ) : (
          <article className="whitespace-pre-wrap break-words rounded-xl bg-slate-900 p-5">
            {review(a)}
          </article>
        )}

        <div className="flex flex-wrap gap-5">
          {step > 0 && (
            <button
              onClick={() =>
                go(step - 1)
              }

              disabled={tooLong}
            >
              Back
            </button>
          )}

          {group && (
            <button
              disabled={tooLong}

              onClick={() =>
                save(false)
              }
            >
              Save draft
            </button>
          )}

          {group && (
            <button
              disabled={tooLong}

              className="rounded bg-cyan-300 px-4 py-2 text-black"

              onClick={() =>
                save(true)
              }
            >
              Save and continue
            </button>
          )}
        </div>
      </fieldset>

      <p role="status">
        {
          tooLong

            ? "Shorten the answer over its limit."

            : busy

              ? "Saving…"

              : notice
        }
      </p>
    </>
  );
}

export default function Interview() {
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
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-16 text-white">
      <Link
        href="/customer-portal"
        className="text-cyan-200"
      >
        ← Customer portal
      </Link>

      <h1 className="text-3xl font-semibold">
        Describe your project
      </h1>

      <p>
        Changing product or industry
        clears its specific answer.
        Only relevant answers are saved.
        Leave out passwords and personal
        records. Saving does not order
        a build or request a quote.
      </p>

      {user ? (
        <Draft
          key={user.uid}
          user={user}
        />
      ) : user === undefined ? (
        <p>
          Checking account…
        </p>
      ) : (
        <Link
          href="/signin"
          className="underline"
        >
          Sign in to start
        </Link>
      )}
    </main>
  );
}
