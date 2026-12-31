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

/* ==========================================
   STOCKAI-CORE DEVELOPMENT LIBRARY
   ========================================== */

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

type Review = {
  job: string;
  path: string;
  hash: string;
  source: string;
  mode: string;
  approved: boolean;
  profile: Record<string, unknown>;
};

/* AUTHORISED LIBRARY REQUEST */

async function api(
  user: User,
  body?: object
) {
  const res = await fetch(
    "/api/admin/library",
    {
      method: body ? "POST" : "GET",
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
      data.error || "Access unavailable."
    );
  }

  return data;
}

/* ==========================================
   ADMIN AUTHENTICATION
   ========================================== */

export default function Library() {
  const [user, set] =
    useState<User | null>(null);

  useEffect(() => {
    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,
        set,
        () => set(null)
      );
    }
  }, []);

  return user
    ? <Panel key={user.uid} user={user} />
    : <p>Owner sign-in required.</p>;
}

const field =
  "my-2 w-full rounded bg-slate-800 p-3";

const button =
  "rounded bg-cyan-300 px-4 py-2 text-black disabled:opacity-50";

/* ==========================================
   LIBRARY MANAGEMENT PANEL
   ========================================== */

function Panel({
  user
}: {
  user: User;
}) {
  const [data, set] =
    useState<Data>();

  const [review, inspect] =
    useState<Review>();

  const [message, say] =
    useState("Loading…");

  const [busy, lock] =
    useState(false);

  useEffect(() => {
    api(user)
      .then(d => {
        set(d);
        say("");
      })
      .catch(e => say(e.message));
  }, [user]);

  async function run(
    body: Record<string, unknown>
  ) {
    if (busy) return;

    lock(true);
    inspect(undefined);
    say("Working…");

    try {
      const result = await api(
        user,
        body
      );

      if (body.action === "inspect") {
        inspect({
          ...result,
          job: body.job,
          path: body.path
        });

        say(
          "Review the source before changing approval."
        );
      } else {
        set(await api(user));

        say("Library updated.");
      }
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Reload and retry."
      );
    } finally {
      lock(false);
    }
  }

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-6 text-white">
      <h1 className="text-3xl">
        CORE website library
      </h1>

      <p
        role="status"
        className="text-cyan-200"
      >
        {message}
      </p>

      <h2 className="text-xl">
        Project components
      </h2>

      <p>
        Review a completed, eligible TSX file.
        Approval lasts 30 days within the same
        project and environment.
      </p>

      <form
        onChange={() => inspect(undefined)}

        onSubmit={e => {
          e.preventDefault();

          const f = new FormData(
            e.currentTarget
          );

          void run({
            action: "inspect",
            job: f.get("job"),
            path: f.get("path")
          });
        }}
      >
        <fieldset disabled={busy}>
          <input
            className={field}
            required
            name="job"
            aria-label="Build job ID"
            placeholder="Build job ID"
          />

          <input
            className={field}
            required
            name="path"
            aria-label="Component path"
            placeholder="src/app/page.tsx"
          />

          <button className={button}>
            Inspect component
          </button>
        </fieldset>
      </form>

      {review && (
        <article>
          <p>
            {review.mode} · {review.job} ·{" "}
            {review.path} ·{" "}

            {review.approved
              ? "Approved"
              : "Inactive"}
          </p>

          <pre className="overflow-auto">
            {JSON.stringify(
              review.profile,
              null,
              2
            )}
          </pre>

          <pre className="my-4 max-h-96 overflow-auto">
            {review.source}
          </pre>

          <button
            disabled={busy}
            className={button}

            onClick={() => {
              if (
                confirm(
                  (
                    review.approved
                      ? "Revoke "
                      : "Approve "
                  ) +

                  review.path +

                  "?"
                )
              ) {
                void run({
                  action: "pattern",
                  job: review.job,
                  path: review.path,
                  hash: review.hash,
                  active: !review.approved
                });
              }
            }}
          >
            {review.approved
              ? "Revoke reuse"
              : "Approve reuse"}
          </button>
        </article>
      )}

      <h2 className="text-xl">
        Configuration templates
      </h2>

      <p>
        Retirement affects future requests.
        TypeScript requires the matching
        package template.
      </p>

      {data?.items.map(c => (
        <article
          key={c.id}
          className="rounded-xl border border-cyan-900 bg-slate-950 p-5"
        >
          <h3>
            {c.path} ·{" "}
            {c.active ? "Active" : "Inactive"}
          </h3>

          <p>
            {c.purpose} · Version{" "}
            {c.id.slice(0, 12)} · Uses{" "}
            {c.uses}
          </p>

          <details>
            <summary>
              Inspect source
            </summary>

            <pre className="overflow-auto p-3">
              {c.source}
            </pre>
          </details>

          <form
            key={c.revision}

            onSubmit={e => {
              e.preventDefault();

              if (
                confirm(
                  (
                    c.active
                      ? "Retire "
                      : "Approve "
                  ) +

                  c.path +

                  "?"
                )
              ) {
                void run({
                  id: c.id,
                  revision: c.revision,
                  active: !c.active,

                  note: new FormData(
                    e.currentTarget
                  ).get("note")
                });
              }
            }}
          >
            <input
              className={field}
              name="note"
              required
              maxLength={300}
              aria-label="Reason for change"
              placeholder="Reason for change"
            />

            <button
              disabled={busy}
              className={button}
            >
              {c.active
                ? "Retire version"
                : "Approve version"}
            </button>
          </form>
        </article>
      ))}

      <h2>Recent template changes</h2>

      {data?.history.map(c => (
        <p key={c.id + "-" + c.revision}>
          {new Date(c.at).toLocaleString("en-ZA")}
          {" "}· {c.path} ·{" "}
          {c.id.slice(0, 12)} ·

          {c.active
            ? " Approved "
            : " Retired "}

          by {c.actor} · {c.note}
        </p>
      ))}
    </main>
  );
}
