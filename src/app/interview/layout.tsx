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

type Snapshot = {
  brief: string;

  key: string;

  enabled: boolean;

  status: string;

  output:
    | Record<string, string[]>
    | null;

  answers: string[];

  revision: number;
};

function Analyst({
  user
}: {
  user: User;
}) {
  const [data, set] =
    useState<Snapshot>();

  const [answers, edit] =
    useState<string[]>([]);

  const [busy, lock] =
    useState(false);

  const [notice, say] =
    useState("");

  const [consent, allow] =
    useState(false);

  const dirty = answers.some(
    (v, i) =>
      v !== (
        data?.answers[i] ?? ""
      )
  );

  async function request(
    method: "GET" | "POST" | "PUT"
  ) {
    if (
      busy ||

      (
        method === "GET" &&

        dirty &&

        !confirm(
          "Discard unsaved follow-up answers?"
        )
      )
    ) {
      return;
    }

    lock(true);

    say("");

    try {
      const res = await fetch(
        "/api/portal/interview/analysis",

        {
          method,

          cache: "no-store",

          headers: {
            Authorization:
              "Bearer " +
              await user.getIdToken(),

            "Content-Type":
              "application/json"
          },

          body:
            method === "GET"

              ? undefined

              : JSON.stringify(
                  method === "POST"

                    ? {
                        key:
                          data?.key,

                        consent
                      }

                    : {
                        key:
                          data?.key,

                        revision:
                          data?.revision,

                        answers
                      }
                )
        }
      );

      const result =
        await res.json();

      if (!res.ok) {
        throw Error(
          result.error ||
          "Request failed."
        );
      }

      const next: Snapshot =
        result;

      set(next);

      edit(
        next.output?.questions.map(
          (_, i) =>
            next.answers[i] ?? ""
        ) ?? []
      );

      allow(false);

      if (method === "PUT") {
        say(
          "Answers saved with this review."
        );
      }
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Please retry."
      );
    } finally {
      lock(false);
    }
  }

  return (
    <section className="mx-auto mb-12 max-w-3xl space-y-4 rounded-xl border border-cyan-800 bg-slate-950/90 p-6 text-white">
      <h2 className="text-2xl font-semibold">
        CORE business analyst
      </h2>

      <p>
        Optional review of your saved
        interview. Save changes above
        and reload the brief here.
        Suggestions and answers stay
        separate from your order.
      </p>

      <button
        disabled={busy}

        className="text-cyan-200 underline"

        onClick={() =>
          request("GET")
        }
      >
        Load saved brief and review
      </button>

      {data && (
        <>
          <details
            open={!data.output}
          >
            <summary className="cursor-pointer">
              Brief used for this review
            </summary>

            <p className="whitespace-pre-wrap break-words py-4">
              {data.brief}
            </p>
          </details>

          {data.output ? (
            <>
              {Object.entries(
                data.output
              ).map(
                ([
                  title,
                  items
                ]) =>

                  title === "questions" ||
                  !items.length

                    ? null

                    : (
                      <article
                        key={title}
                      >
                        <h3 className="font-semibold capitalize text-cyan-200">
                          {title}
                        </h3>

                        <ul className="list-disc space-y-2 pl-5">
                          {items.map(
                            (item, i) => (
                              <li
                                key={i}
                              >
                                {item}
                              </li>
                            )
                          )}
                        </ul>
                      </article>
                    )
              )}

              {data.output.questions.map(
                (question, i) => (
                  <label
                    key={i}
                    className="block"
                  >
                    {question}

                    <textarea
                      disabled={busy}

                      maxLength={600}

                      rows={3}

                      value={
                        answers[i] ?? ""
                      }

                      className="mt-2 block w-full rounded bg-slate-900 p-3"

                      onChange={e =>
                        edit(
                          answers.map(
                            (v, j) =>
                              i === j

                                ? e.target.value

                                : v
                          )
                        )
                      }
                    />
                  </label>
                )
              )}

              {!!answers.length && (
                <button
                  disabled={
                    busy || !dirty
                  }

                  className="rounded bg-cyan-300 px-4 py-2 text-black disabled:opacity-50"

                  onClick={() =>
                    request("PUT")
                  }
                >
                  Save follow-up answers
                </button>
              )}
            </>
          ) : data.status !== "new" ? (
            <p>
              Review pending or awaiting
              investigation. Reload to check.
            </p>
          ) : !data.enabled ? (
            <p>
              AI review is currently off.
              Your interview remains saved.
            </p>
          ) : (
            <>
              <p>
                Remove personal records,
                credentials and confidential
                details before proceeding.
              </p>

              <label className="block">
                <input
                  type="checkbox"

                  checked={consent}

                  disabled={busy}

                  onChange={e =>
                    allow(
                      e.target.checked
                    )
                  }
                />

                {" "}

                I agree to send the displayed
                brief to StockAI-Pro’s external
                AI provider for analysis.
              </label>

              <button
                disabled={
                  busy || !consent
                }

                onClick={() =>
                  request("POST")
                }

                className="rounded bg-cyan-300 px-4 py-2 text-black disabled:opacity-50"
              >
                Analyse brief
              </button>
            </>
          )}
        </>
      )}

      <p role="status">
        {
          busy
            ? "Working…"
            : notice
        }
      </p>
    </section>
  );
}

export default function InterviewLayout({
  children
}: {
  children: React.ReactNode;
}) {
  const [user, setUser] =
    useState<User | null>(null);

  useEffect(() => {
    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,

        setUser
      );
    }
  }, []);

  return (
    <>
      {children}

      {user && (
        <Analyst
          key={user.uid}
          user={user}
        />
      )}
    </>
  );
}
