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

type Site = {
  job: string;
  title: string;
  test: boolean;
};

type Preview = {
  version: number;

  draft: {
    kind: string;
    title: string;
    text: string;
  };
};

const button =
  "rounded border border-cyan-400 px-4 py-2 disabled:opacity-50";

const input =
  "block w-full rounded bg-slate-900 p-3";

function CopyRecord({
  user
}: {
  user: User;
}) {
  const [sites, list] =
    useState<Site[]>([]);

  const [next, cursor] =
    useState("");

  const [from, source] =
    useState("");

  const [to, target] =
    useState("");

  const [code, edit] =
    useState("");

  const [preview, show] =
    useState<Preview | null>(null);

  const [busy, lock] =
    useState(false);

  const [notice, say] =
    useState("");

  const selected = sites.find(
    s => s.job === from
  );

  function reset() {
    show(null);
    say("");
  }

  async function run(
    action:
      | "sites"
      | "preview"
      | "copy"
  ) {
    if (
      busy ||

      (
        action === "copy" &&
        !preview
      )
    ) {
      return;
    }

    lock(true);

    reset();

    try {
      const headers = {
        Authorization:
          "Bearer " +
          await user.getIdToken()
      };

      if (action === "sites") {
        const res = await fetch(
          "/api/portal/website-projects?after=" +

          encodeURIComponent(next),

          {
            headers,

            cache: "no-store"
          }
        );

        if (!res.ok) {
          throw Error();
        }

        const data = await res.json();

        const rows: Site[] =
          data.projects;

        list(
          next
            ? [
                ...sites,

                ...rows.filter(
                  s =>
                    !sites.some(
                      p => p.job === s.job
                    )
                )
              ]
            : rows
        );

        if (!next) {
          source("");
          target("");
        }

        cursor(data.next ?? "");

        if (!rows.length) {
          say(
            "No eligible Websites on this page."
          );
        }

        return;
      }

      const res = await fetch(
        "/api/portal/knowledge-copy",

        {
          method: "POST",

          cache: "no-store",

          headers: {
            ...headers,

            "Content-Type": "application/json"
          },

          body: JSON.stringify({
            action,

            from,

            to,

            code,

            version: preview?.version
          })
        }
      );

      const data = await res.json();

      if (res.status === 403) {
        return say(
          "Check ownership and save both business profiles first."
        );
      }

      if (!res.ok) {
        return say(
          data.error ||

          "Check the Websites and record code."
        );
      }

      if (action === "preview") {
        show(data);

      } else {
        say(
          "Draft created. Load the destination Website in the library below and refresh its records to review it."
        );
      }

    } catch {
      say(
        "Request could not be confirmed. Check the destination library before retrying."
      );

    } finally {
      lock(false);
    }
  }

  return (
    <details className="glass-panel mx-auto my-4 max-w-4xl p-5 text-white">
      <summary className="cursor-pointer text-cyan-200">
        Copy approved knowledge between Websites
      </summary>

      <fieldset
        disabled={busy}
        className="mt-4 min-w-0 space-y-4"
      >
        <p>
          Copy one approved product, service,
          policy or FAQ as a separate draft.
          Later changes and withdrawals stay
          on the Website where you make them.
        </p>

        <button
          className={button}
          onClick={() => run("sites")}
        >
          {next
            ? "Load more Websites"
            : "Load Websites"}
        </button>

        <label className="block">
          Source Website

          <select
            className={input}
            value={from}
            onChange={e => {
              source(e.target.value);

              target("");

              reset();
            }}
          >
            <option value="">
              Select source
            </option>

            {sites.map(s => (
              <option
                key={s.job}
                value={s.job}
              >
                {s.title}

                {" "}·{" "}

                {s.test ? "Test" : "Live"}

                {" "}·{" "}

                {s.job}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          Destination Website in the same environment

          <select
            className={input}
            value={to}
            onChange={e => {
              target(e.target.value);

              reset();
            }}
          >
            <option value="">
              Select destination
            </option>

            {sites
              .filter(
                s =>
                  s.job !== from &&

                  s.test === selected?.test
              )
              .map(s => (
                <option
                  key={s.job}
                  value={s.job}
                >
                  {s.title}

                  {" "}·{" "}

                  {s.job}
                </option>
              ))}
          </select>
        </label>

        <label className="block">
          Source record code

          <input
            className={input}

            maxLength={64}

            value={code}

            onChange={e => {
              edit(
                e.target.value
                  .trim()
                  .toUpperCase()
              );

              reset();
            }}
          />
        </label>

        <button
          className={button}

          disabled={
            !from ||

            !to ||

            !/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(
              code
            )
          }

          onClick={() => run("preview")}
        >
          Preview approved record
        </button>

        {preview && (
          <article className="space-y-3 break-words">
            <h3>
              {preview.draft.kind}

              {" "}·{" "}

              {preview.draft.title}
            </h3>

            <p className="whitespace-pre-wrap">
              {preview.draft.text}
            </p>

            <button
              className={button}

              onClick={() => run("copy")}
            >
              Create destination draft
            </button>
          </article>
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
        <CopyRecord
          key={user.uid}
          user={user}
        />
      )}

      {children}
    </>
  );
}
