"use client";

import {
  useState,
  useEffect
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

import {
  keys,
  networks,
  type Links
} from "@/lib/socialLinks";

export default function SocialLinks() {
  const [user, set] =
    useState<User | null>(null);

  useEffect(() => {
    const auth = clientAuth();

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
    : null;
}

function Panel({
  user
}: {
  user: User;
}) {
  const [sites, list] = useState<
    {
      id: string;
      title: string;
      test: boolean;
    }[]
  >([]);

  const [project, choose] =
    useState("");

  const [settings, set] = useState<{
    version: string;
    links: Links;
  }>();

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  async function run(
    action: string,
    site = project
  ) {
    if (busy) return;

    lock(true);

    say("");

    if (action !== "save") {
      set(undefined);

      choose(site);
    }

    try {
      const load = action === "list";

      if (!load && !site) return;

      const token =
        await user.getIdToken();

      if (
        clientAuth()?.currentUser?.uid !==
        user.uid
      ) {
        throw Error(
          "Sign in again."
        );
      }

      const res = await fetch(
        load
          ? "/api/portal"
          : "/api/portal/social-links",

        {
          method:
            load ? "GET" : "POST",

          cache:
            "no-store",

          headers: {
            Authorization:
              "Bearer " + token,

            "Content-Type":
              "application/json"
          },

          body: load
            ? undefined
            : JSON.stringify({
                action,

                project:
                  site,

                ...(
                  action === "save"
                    ? settings
                    : {}
                )
              })
        }
      );

      const data = await res.json();

      if (!res.ok) {
        throw Error(
          data.message ||
          "Try again."
        );
      }

      if (load) {
        list(
          data.projects.filter(
            (p: {
              test: boolean;
            }) => !p.test
          )
        );
      } else {
        set(data);
      }

      if (action === "save") {
        say(
          "Saved. Open pages refresh within about a minute."
        );
      }
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Try again."
      );
    } finally {
      lock(false);
    }
  }

  return (
    <details className="mx-auto max-w-5xl rounded-xl border border-slate-700 bg-slate-950 p-5 text-white">
      <summary className="cursor-pointer font-semibold text-cyan-200">
        Social links
      </summary>

      <fieldset
        disabled={busy}
        className="mt-4 space-y-4"
      >
        <button
          type="button"
          onClick={() => run("list", "")}
        >
          Load websites
        </button>

        <select
          aria-label="Website"
          className="block w-full rounded bg-slate-800 p-3"
          value={project}
          onChange={(e) =>
            run(
              "read",
              e.target.value
            )
          }
        >
          <option value="">
            Choose a website
          </option>

          {sites.map((s) => (
            <option
              value={s.id}
              key={s.id}
            >
              {s.title}
              {" · "}
              {s.id.slice(-8)}
            </option>
          ))}
        </select>

        {settings && (
          <>
            <p>
              Paste a public profile link without
              tracking parameters. Turn on the
              profiles to display and save.
            </p>

            {keys.map((k) => {
              const row =
                settings.links[k];

              const edit = (
                patch: Partial<typeof row>
              ) =>
                set({
                  ...settings,

                  links: {
                    ...settings.links,

                    [k]: {
                      ...row,
                      ...patch
                    }
                  }
                });

              return (
                <div
                  key={k}
                  className="grid gap-2 sm:grid-cols-[10rem_1fr]"
                >
                  <label>
                    <input
                      type="checkbox"
                      role="switch"
                      checked={row.enabled}
                      onChange={(e) =>
                        edit({
                          enabled:
                            e.target.checked
                        })
                      }
                    />{" "}

                    {networks[k][0]}
                  </label>

                  <input
                    type="url"
                    aria-label={
                      networks[k][0] + " URL"
                    }
                    value={row.url}
                    maxLength={240}
                    onChange={(e) =>
                      edit({
                        url:
                          e.target.value
                      })
                    }
                    className="min-w-0 rounded bg-slate-800 p-2"
                    placeholder={
                      "https://" +
                      networks[k][1] +
                      "/"
                    }
                  />
                </div>
              );
            })}

            <button
              type="button"
              className="rounded bg-cyan-200 p-3 text-slate-950"
              onClick={() => run("save")}
            >
              Save links
            </button>

            <button
              type="button"
              className="ml-4 underline"
              onClick={() => run("read")}
            >
              Reload
            </button>
          </>
        )}

        <p role="status">
          {busy
            ? "Working…"
            : message}
        </p>
      </fieldset>
    </details>
  );
}
