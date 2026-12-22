"use client";

import {
  useEffect,
  useState,
  type ReactNode
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

type Result = {
  name: string;

  revision: number;

  paths: string[];

  files?: [string, string][];
};

const button =
  "rounded border border-cyan-400 px-4 py-2 disabled:opacity-50";

function Verification({
  user,
  id,
  revision
}: {
  user: User;
  id: string;
  revision: number;
}) {
  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  async function check(
    action: "queue" | "status"
  ) {
    if (busy) {
      return;
    }

    lock(true);

    try {
      const res = await fetch(
        "/api/admin/internal-check",

        {
          method: "POST",

          cache: "no-store",

          headers: {
            Authorization:
              "Bearer " +
              await user.getIdToken(),

            "Content-Type":
              "application/json"
          },

          body: JSON.stringify({
            id,

            revision,

            action
          })
        }
      );

      const data = await res.json();

      say(
        res.ok

          ? "Revision " +

            revision +

            " · " +

            data.state +

            " · Attempt " +

            data.attempt +

            " " +

            (data.detail || "")

          : data.error ||

            "Verification unavailable."
      );

    } catch {
      say(
        "Request could not be confirmed. Refresh status."
      );

    } finally {
      lock(false);
    }
  }

  return (
    <fieldset
      disabled={busy}

      className="space-y-3"
    >
      <button
        className={button}

        onClick={() => check("queue")}
      >
        Verify or retry failed check
      </button>

      <button
        className={button}

        onClick={() => check("status")}
      >
        Refresh status
      </button>

      <p role="status">
        {busy
          ? "Contacting verification queue…"
          : message}
      </p>

      <p>
        Queued checks need the dedicated worker.
        Verification does not publish a product.
      </p>
    </fieldset>
  );
}

function Generate({
  user
}: {
  user: User;
}) {
  const [id, setId] =
    useState("");

  const [data, show] =
    useState<Result | null>(null);

  const [notice, say] =
    useState("");

  const [busy, lock] =
    useState(false);

  async function run(
    form?: FormData
  ) {
    if (
      busy ||
      !id
    ) {
      return;
    }

    lock(true);

    say("");

    if (!form) {
      show(null);
    }

    try {
      const res = await fetch(
        "/api/admin/internal-source",

        {
          method: "POST",

          cache: "no-store",

          headers: {
            Authorization:
              "Bearer " +
              await user.getIdToken(),

            "Content-Type":
              "application/json"
          },

          body: JSON.stringify({
            id,

            action:
              form
                ? "generate"
                : "load",

            revision:
              data?.revision,

            copy:
              form?.getAll("copy")
          })
        }
      );

      const result = await res.json();

      if (res.status === 403) {
        show(null);

        return say(
          "Owner access required."
        );
      }

      if (!res.ok) {
        return say(
          result.error ||

          "Check the plan and total content size."
        );
      }

      show(result);

    } catch {
      say(
        "Request could not be confirmed. Reload the saved plan."
      );

    } finally {
      lock(false);
    }
  }

  return (
    <details className="glass-panel mx-auto my-4 max-w-5xl p-5 text-white">
      <summary className="cursor-pointer text-cyan-200">
        Generate internal Website source
      </summary>

      <fieldset
        disabled={busy}

        className="mt-4 min-w-0 space-y-4"
      >
        <p>
          For page-only plans with the CORE
          voice and page finder.

          {" "}Enter public copy below.

          {" "}The private brief stays out
          of the generated pages.

          {" "}Save a new plan revision to
          change saved source.
        </p>

        <label className="block">
          Catalogue product ID

          <input
            className="block w-full rounded bg-slate-900 p-3"

            value={id}

            maxLength={64}

            onChange={e => {
              setId(
                e.target.value.trim()
              );

              show(null);

              say("");
            }}
          />
        </label>

        <button
          className={button}

          disabled={!id}

          onClick={() => run()}
        >
          Load saved plan
        </button>

        {data && (
          <>
            <h3>
              {data.name}

              {" "}· Revision{" "}

              {data.revision}
            </h3>

            {data.files
              ? (
                  <>
                    <p>
                      {data.files.length}

                      {" "}source files inspected.

                      {" "}Compilation and publication
                      are separate steps.
                    </p>

                    <Verification
                      user={user}

                      id={id}

                      revision={data.revision}
                    />

                    {data.files.map(
                      ([path, source]) => (
                        <details key={path}>
                          <summary className="cursor-pointer break-all text-cyan-200">
                            {path}
                          </summary>

                          <pre className="max-h-96 overflow-auto bg-slate-950 p-3">
                            {source}
                          </pre>
                        </details>
                      )
                    )}
                  </>
                )

              : (
                  <form
                    className="space-y-4"

                    onSubmit={e => {
                      e.preventDefault();

                      void run(
                        new FormData(
                          e.currentTarget
                        )
                      );
                    }}
                  >
                    {data.paths.map(
                      path => (
                        <label
                          className="block"

                          key={path}
                        >
                          {path}

                          <textarea
                            className="block w-full rounded bg-slate-900 p-3"

                            name="copy"

                            required

                            maxLength={4000}

                            rows={4}
                          />
                        </label>
                      )
                    )}

                    <button className={button}>
                      Generate and inspect source
                    </button>
                  </form>
                )}
          </>
        )}

        <p role="status">
          {busy
            ? "Working…"
            : notice}
        </p>
      </fieldset>
    </details>
  );
}

export default function Template({
  children
}: {
  children: ReactNode;
}) {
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

  return (
    <>
      {user && (
        <Generate
          key={user.uid}

          user={user}
        />
      )}

      {children}
    </>
  );
}
