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

type Sector = {
  id: string;

  title: string;

  total: number;

  repaired: number;

  available: number;

  coverage: number | null;

  templates: {
    key: string;

    label: string;

    checked: number;

    matched: number;
  }[];

  features: {
    name: string;

    count: number;
  }[];
};

function Sectors({
  user
}: {
  user: User;
}) {
  const [mode, select] =
    useState("test");

  const [rows, show] =
    useState<Sector[]>([]);

  const [busy, lock] =
    useState(false);

  const [notice, say] =
    useState("");

  async function load() {
    if (busy) return;

    lock(true);

    show([]);

    say("");

    try {
      const res = await fetch(
        "/api/admin/sector-memory?mode=" +
          mode,

        {
          cache: "no-store",

          headers: {
            Authorization:
              "Bearer " +
              await user.getIdToken()
          }
        }
      );

      if (res.status === 403) {
        return say(
          "Owner access required."
        );
      }

      if (!res.ok) {
        throw Error();
      }

      const data =
        await res.json();

      if (
        data.mode !== mode ||

        !Array.isArray(data.rows)
      ) {
        throw Error();
      }

      show(data.rows);
    } catch {
      say(
        "Unable to load sector records. Please retry."
      );
    } finally {
      lock(false);
    }
  }

  return (
    <section className="mx-auto max-w-6xl space-y-4 p-6 text-white">
      <h2 className="text-2xl">
        Website module coverage by sector
      </h2>

      <p>
        Coverage counts distinct modules in
        eligible demo packages since tracking
        began, divided by the current module
        catalogue. Template comparisons check
        the packaged file fingerprints against
        CORE templates at build time. They do
        not test live behaviour.
      </p>

      <fieldset
        disabled={busy}
        className="flex flex-wrap gap-3"
      >
        <label>
          Sector report environment{" "}

          <select
            className="rounded bg-slate-900 p-2"
            value={mode}
            onChange={e => {
              select(e.target.value);

              show([]);

              say("");
            }}
          >
            <option value="test">
              Test
            </option>

            <option value="live">
              Live
            </option>
          </select>
        </label>

        <button
          className="rounded border border-cyan-400 px-4 py-2"
          onClick={load}
        >
          Load sector report
        </button>
      </fieldset>

      <p role="status">
        {busy
          ? "Loading…"
          : notice}
      </p>

      <div className="grid gap-4 md:grid-cols-2">
        {rows.map(r => (
          <article
            key={r.id}
            className="glass-panel space-y-2 p-5"
          >
            <h3 className="text-xl">
              {r.title}
            </h3>

            {r.coverage === null ? (
              <p>
                No eligible sample yet
              </p>
            ) : (
              <>
                <p className="text-cyan-200">
                  {r.coverage}% ·{" "}

                  {r.features.length} of{" "}

                  {r.available} modules
                </p>

                <progress
                  aria-label={
                    r.title +
                    " module coverage"
                  }
                  className="w-full"
                  max={100}
                  value={r.coverage}
                />

                <p>
                  {r.total} packages ·{" "}

                  {r.repaired} with
                  recorded repairs
                </p>

                <details>
                  <summary>
                    Packages per module
                  </summary>

                  {r.features.map(f => (
                    <p key={f.name}>
                      {f.name} · {f.count}
                    </p>
                  ))}
                </details>

                <details>
                  <summary>
                    Matching CORE templates
                  </summary>

                  {!r.templates.length && (
                    <p>
                      No comparisons recorded yet.
                    </p>
                  )}

                  {r.templates.map(t => (
                    <p key={t.key}>
                      {t.label} ·{" "}

                      {t.matched} of{" "}

                      {t.checked} matched

                      {t.matched < t.checked && (
                        <span className="text-amber-300">
                          {" "}·{" "}

                          {t.checked - t.matched}

                          {" "}require review
                        </span>
                      )}
                    </p>
                  ))}
                </details>
              </>
            )}
          </article>
        ))}
      </div>
    </section>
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
      {children}

      {user && (
        <Sectors
          key={user.uid}
          user={user}
        />
      )}
    </>
  );
}
