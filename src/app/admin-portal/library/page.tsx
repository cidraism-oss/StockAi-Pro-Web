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

type Version = {
  id: string;

  path: string;

  active: boolean;

  revision: number;
};

type Data = {
  items: (
    Version & {
      source: string;

      purpose: string;

      uses: number;
    }
  )[];

  history: (
    Version & {
      at: number;

      note: string;

      actor: string;
    }
  )[];
};

async function api(
  user: User,
  body?: object
) {
  const res = await fetch(
    "/api/admin/library",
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
      "Access unavailable."
    );
  }

  return data;
}

export default function Library() {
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
          key={user.uid}
          user={user}
        />
      )
    : (
        <p>
          Owner sign-in required.
        </p>
      );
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
    message,
    say
  ] = useState("Loading…");

  const [
    busy,
    lock
  ] = useState(false);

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

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-6 text-white">
      <h1 className="text-3xl">
        StockAI-Neural · Website library
      </h1>

      <p>
        Review each version before approval.
        Retirement affects future requests only.
        The TypeScript template requires the
        matching package template.
      </p>

      <p
        role="status"
        className="text-cyan-200"
      >
        {message}
      </p>

      {data?.items.map(
        c => (
          <article
            key={c.id}
            className="rounded-xl border border-cyan-900 bg-slate-950 p-5"
          >
            <h2 className="text-xl">
              {c.path}

              {" · "}

              {c.active
                ? "Active"
                : "Inactive"}
            </h2>

            <p>
              {c.purpose}

              {" · Version "}

              {c.id.slice(0, 12)}
            </p>

            <p>
              Provider requests skipped
              {" · "}
              {c.uses}
            </p>

            <details className="my-4">
              <summary>
                Inspect source
              </summary>

              <pre className="overflow-auto p-3">
                {c.source}
              </pre>
            </details>

            <form
              key={c.revision}
              onSubmit={async e => {
                e.preventDefault();

                const note =
                  new FormData(
                    e.currentTarget
                  ).get("note");

                if (
                  busy ||
                  !confirm(
                    (
                      c.active
                        ? "Retire "
                        : "Approve "
                    ) +
                    c.path +
                    "?"
                  )
                ) {
                  return;
                }

                lock(true);

                try {
                  await api(
                    user,
                    {
                      id: c.id,

                      revision:
                        c.revision,

                      active:
                        !c.active,

                      note
                    }
                  );

                  set(
                    await api(user)
                  );

                  say(
                    "Library updated."
                  );
                } catch (err) {
                  say(
                    err instanceof Error
                      ? err.message
                      : "Reload and retry."
                  );
                } finally {
                  lock(false);
                }
              }}
            >
              <input
                className="my-2 w-full rounded bg-slate-800 p-3"
                name="note"
                required
                maxLength={300}
                aria-label="Reason for change"
                placeholder="Reason for change"
              />

              <button
                disabled={busy}
                className="rounded bg-cyan-300 px-4 py-2 text-black"
              >
                {c.active
                  ? "Retire version"
                  : "Approve version"}
              </button>
            </form>
          </article>
        )
      )}

      <h2>
        Recent changes
      </h2>

      {data?.history.map(
        c => (
          <p
            key={
              c.id +
              "-" +
              c.revision
            }
          >
            {new Date(
              c.at
            ).toLocaleString("en-ZA")}

            {" · "}

            {c.path}

            {" · "}

            {c.id.slice(0, 12)}

            {" · "}

            {c.active
              ? " Approved "
              : " Retired "}

            by {c.actor}

            {" · "}

            {c.note}
          </p>
        )
      )}
    </main>
  );
}
