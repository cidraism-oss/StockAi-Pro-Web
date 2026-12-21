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

type Plan = {
  brief: string;

  paths: string[];

  selected: string[];

  moduleIds: string[];

  files: string[];
};

type Data = {
  name: string;

  stamp: string;

  revision: number;

  options: string[];

  changed: boolean;

  plan: Plan | null;
};

const input =
  "block w-full rounded bg-slate-900 p-3";

const button =
  "rounded border border-cyan-400 px-4 py-2 disabled:opacity-50";

function Planner({
  user
}: {
  user: User;
}) {
  const [id, setId] =
    useState("");

  const [data, show] =
    useState<Data | null>(null);

  const [busy, lock] =
    useState(false);

  const [notice, say] =
    useState("");

  async function run(
    form?: FormData
  ) {
    if (
      busy ||

      !id ||

      (
        form &&
        !data
      )
    ) {
      return;
    }

    lock(true);

    say("");

    try {
      const body = form
        ? {
            id,

            action: "save",

            engine: "website",

            revision: data?.revision,

            stamp: data?.stamp,

            brief: form.get("brief"),

            selected:
              form.getAll("module"),

            paths: String(
              form.get("paths")
            )
              .split("\n")
              .map(
                s => s.trim()
              )
              .filter(Boolean),

            confirmed:
              form.has("confirmed")
          }

        : {
            id,

            action: "load"
          };

      const res = await fetch(
        "/api/admin/internal-websites",

        {
          method: "POST",

          cache: "no-store",

          body: JSON.stringify(body),

          headers: {
            "Content-Type":
              "application/json",

            Authorization:
              "Bearer " +
              await user.getIdToken()
          }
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

          "Check the product ID and retry."
        );
      }

      show(result);

      say(
        form
          ? "Website plan saved. No build was started."
          : "Product loaded."
      );

    } catch {
      say(
        "Request could not be confirmed. Reload the product to check."
      );

    } finally {
      lock(false);
    }
  }

  return (
    <details className="glass-panel mx-auto my-4 max-w-5xl p-5 text-white">
      <summary className="cursor-pointer text-cyan-200">
        Internal Website planning
      </summary>

      <fieldset
        disabled={busy}

        className="mt-4 min-w-0 space-y-4"
      >
        <p>
          Save a product below with Published
          and Demo enabled both unchecked.

          {" "}Enter its catalogue ID here.

          {" "}Only saved changes appear
          in the plan.
        </p>

        <label className="block">
          Catalogue product ID

          <input
            className={input}

            maxLength={64}

            value={id}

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
          Load saved product
        </button>

        {data && (
          <form
            key={
              id +
              data.stamp +
              data.revision
            }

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
            <h3 className="text-xl">
              {data.name}

              {" "}· Revision{" "}

              {data.revision}
            </h3>

            {data.changed && (
              <p className="text-amber-300">
                The catalogue entry changed
                since this plan was saved.
              </p>
            )}

            <label className="block">
              Website brief

              <textarea
                className={input}

                name="brief"

                required

                rows={5}

                maxLength={4000}

                defaultValue={
                  data.plan?.brief ?? ""
                }
              />
            </label>

            <label className="block">
              Page paths, one per line.
              Include / for Home.

              <textarea
                className={input}

                name="paths"

                required

                rows={4}

                defaultValue={
                  data.plan?.paths.join("\n") ??

                  "/\n/about\n/contact"
                }
              />
            </label>

            <p>
              AI and voice are included.

              {" "}Required dependencies are
              added automatically.
            </p>

            <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
              {data.options.map(k => (
                <label key={k}>
                  <input
                    type="checkbox"

                    name="module"

                    value={k}

                    defaultChecked={
                      data.plan?.selected.includes(k)
                    }
                  />

                  {" "}{k}
                </label>
              ))}
            </div>

            <label className="block">
              <input
                type="checkbox"

                name="confirmed"

                required
              />

              {" "}I reviewed these routes
              and modules.
            </label>

            <button className={button}>
              Save Website plan
            </button>

            {data.plan && (
              <details>
                <summary>
                  Saved plan

                  {" "}·{" "}

                  {data.plan.files.length}

                  {" "}proposed files
                </summary>

                <p>
                  Modules

                  {" "}·{" "}

                  {data.plan.moduleIds.join(", ")}
                </p>

                {data.plan.files.map(
                  path => (
                    <div
                      className="break-all font-mono"

                      key={path}
                    >
                      {path}
                    </div>
                  )
                )}
              </details>
            )}
          </form>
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

export default function Layout({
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
        <Planner
          key={user.uid}
          user={user}
        />
      )}

      {children}
    </>
  );
}
