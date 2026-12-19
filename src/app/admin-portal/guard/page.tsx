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

type Data = {
  version: number;

  defaults: string[];

  rules: {
    phrase: string;
    action: string;
  }[];

  events: {
    at: number;
    uid: string;
    stage: string;
    action: string;
    match: string;
  }[];

  changes: {
    at: number;
    actor: string;
    action: string;
    phrase: string;
    note: string;
  }[];
};

export default function Guard() {
  const [
    user,
    set
  ] = useState<User | null>(null);

  useEffect(() => {
    const auth =
      clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,
        set
      );
    }
  }, []);

  return user
    ? (
        <Panel
          user={user}
          key={user.uid}
        />
      )
    : (
        <p>
          Owner sign-in required.
        </p>
      );
}

async function api(
  user: User,
  body?: object
) {
  const res = await fetch(
    "/api/admin/guard",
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

  const data =
    await res.json();

  if (!res.ok) {
    throw Error(
      data.error ||
      "Unable to access Guard."
    );
  }

  return data;
}

function Panel({
  user
}: {
  user: User;
}) {
  const [
    data,
    set
  ] = useState<Data>();

  const [
    busy,
    lock
  ] = useState(false);

  const [
    message,
    say
  ] = useState("Loading…");

  useEffect(() => {
    api(user)
      .then(d => {
        set(d);

        say("");
      })
      .catch(
        e => say(e.message)
      );
  }, [user]);

  async function submit(
    form: HTMLFormElement,
    test = false
  ) {
    if (!data || busy) {
      return;
    }

    const fields =
      Object.fromEntries(
        new FormData(form)
      );

    if (
      !test &&
      !confirm(
        "Apply this rule change to future checks?"
      )
    ) {
      return;
    }

    lock(true);

    try {
      const r = await api(
        user,
        {
          ...fields,

          version:
            data.version
        }
      );

      if (test) {
        say(
          r.action.toUpperCase() +
          " · " +
          (
            r.match ||
            "No phrase matched"
          )
        );
      } else {
        set(
          await api(user)
        );

        form.reset();

        say("Rules saved.");
      }
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Reload and try again."
      );
    } finally {
      lock(false);
    }
  }

  const field =
    "block w-full rounded bg-slate-800 p-3 my-2";

  const button =
    "rounded bg-cyan-300 px-4 py-2 text-black";

  return (
    <main className="mx-auto max-w-4xl space-y-5 p-6 text-white">
      <h1 className="text-3xl">
        StockAI-Guard · Build restrictions
      </h1>

      <p
        role="status"
        className="text-cyan-200"
      >
        {message}
      </p>

      {data && (
        <>
          <p>
            Block declines a request.
            Review pauses it for clarification.
            Both stop processing.
          </p>

          <details>
            <summary>
              Built-in examples
            </summary>

            {data.defaults.map(
              s => (
                <p key={s}>
                  {s}
                </p>
              )
            )}
          </details>

          <fieldset
            disabled={busy}
            className="space-y-5"
          >
            <form
              onSubmit={e => {
                e.preventDefault();

                void submit(
                  e.currentTarget
                );
              }}
            >
              <label>
                Phrase to add, change or remove

                <input
                  className={field}
                  name="phrase"
                  minLength={3}
                  maxLength={100}
                  required
                />
              </label>

              <select
                aria-label="Decision"
                className={field}
                name="action"
              >
                <option value="review">
                  Review
                </option>

                <option value="block">
                  Block
                </option>

                <option value="remove">
                  Remove custom rule
                </option>
              </select>

              <label>
                Internal reason

                <input
                  name="note"
                  className={field}
                  required
                  maxLength={400}
                />
              </label>

              <button className={button}>
                Save rule
              </button>
            </form>

            <form
              onSubmit={e => {
                e.preventDefault();

                void submit(
                  e.currentTarget,
                  true
                );
              }}
            >
              <label>
                Test saved rules without
                creating a build

                <textarea
                  className={field}
                  name="text"
                  required
                  maxLength={3000}
                />
              </label>

              <input
                type="hidden"
                name="action"
                value="test"
              />

              <button className={button}>
                Test brief
              </button>
            </form>
          </fieldset>

          <h2>
            Custom rules · {data.rules.length}
          </h2>

          {data.rules.map(
            r => (
              <p key={r.phrase}>
                {r.action}

                {" · "}

                {r.phrase}
              </p>
            )
          )}

          <h2>
            Recent stopped requests
          </h2>

          {data.events.map(
            (e, i) => (
              <p key={i}>
                {new Date(
                  e.at
                ).toLocaleString("en-ZA")}

                {" · "}

                {e.uid}

                {" · "}

                {e.stage}

                {" · "}

                {e.action}

                {" · "}

                {e.match}
              </p>
            )
          )}

          <h2>
            Rule history
          </h2>

          {data.changes.map(
            (c, i) => (
              <p key={i}>
                {new Date(
                  c.at
                ).toLocaleString("en-ZA")}

                {" · "}

                {c.actor}

                {" · "}

                {c.action}

                {" · "}

                {c.phrase}

                {" · "}

                {c.note}
              </p>
            )
          )}
        </>
      )}
    </main>
  );
}
