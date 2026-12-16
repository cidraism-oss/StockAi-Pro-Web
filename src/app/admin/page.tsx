"use client";

import Link from "next/link";

import {
  useEffect,
  useState,
  type FormEvent
} from "react";

import {
  onAuthStateChanged
} from "firebase/auth";

import {
  clientAuth
} from "../../lib/clientAuth";

import {
  useLanguage
} from "../../i18n/Language";

import {
  keys,
  options,
  type Flags
} from "../../lib/platform";

type Report = {
  partial: boolean;

  settings: Flags;

  owner: boolean;

  revision: number;

  events: {
    source: string;

    at: number;

    actor: string;

    action: string;

    target: string;

    detail: string;
  }[];
};

const links = [
  [
    "Dashboard",
    "/admin-portal/overview"
  ],

  [
    "Quotes",
    "/admin-portal"
  ],

  [
    "Customers",
    "/admin-portal/overview/customers"
  ],

  [
    "Products",
    "/admin-portal/products"
  ],

  [
    "Engines",
    "/admin-portal/overview/engines"
  ],

  [
    "Support and demos",
    "/admin-portal/support"
  ]
];

export default function Admin() {
  const { t, locale } =
    useLanguage();

  const [data, setData] =
    useState<Report | null>(null);

  const [owner, setOwner] =
    useState("");

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState(t("loading"));

  useEffect(() => {
    const auth = clientAuth();

    if (!auth) {
      say("Accounts are offline.");

      return;
    }

    let version = 0;

    const stop = onAuthStateChanged(
      auth,

      async user => {
        const id = ++version;

        setData(null);

        if (!user) {
          location.replace(
            "/signin"
          );

          return;
        }

        try {
          const res = await fetch(
            "/api/admin/platform",

            {
              cache: "no-store",

              headers: {
                Authorization:
                  "Bearer " +
                  (
                    await user.getIdToken()
                  )
              }
            }
          );

          if (!res.ok) {
            throw Error();
          }

          const result =
            await res.json();

          if (id === version) {
            setOwner(user.uid);

            setData(result);

            say("");
          }
        } catch {
          if (id === version) {
            say(
              "Check administrator access, connection and audit indexes."
            );
          }
        }
      }
    );

    return () => {
      version++;

      stop();
    };
  }, []);

  async function save(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    const user =
      clientAuth()?.currentUser;

    if (
      !user ||
      user.uid !== owner ||
      busy ||
      !data
    ) {
      return;
    }

    const form = new FormData(
      e.currentTarget
    );

    const settings =
      Object.fromEntries(
        keys.map(k => [
          k,
          form.has(k)
        ])
      );

    const changed = keys.filter(
      k =>
        settings[k] !==
        data.settings[k]
    );

    if (!changed.length) {
      say("No changes selected.");

      return;
    }

    if (
      !confirm(
        changed
          .map(
            k =>
              options[k] +
              " · " +
              (
                settings[k]
                  ? "ON"
                  : "OFF"
              )
          )
          .join("\n")
      )
    ) {
      return;
    }

    lock(true);

    try {
      const res = await fetch(
        "/api/admin/platform",

        {
          method: "POST",

          headers: {
            Authorization:
              "Bearer " +
              (
                await user.getIdToken()
              ),

            "Content-Type":
              "application/json"
          },

          body: JSON.stringify({
            settings,

            revision:
              data.revision,

            reason:
              form.get("reason")
          })
        }
      );

      if (!res.ok) {
        throw Error();
      }

      location.reload();
    } catch {
      say(
        "Save not confirmed. Refresh before retrying."
      );

      lock(false);
    }
  }

  return (
    <section className="mx-auto max-w-6xl space-y-6 p-6">
      <h1 className="gradient-text text-4xl font-bold">
        {t("admin")} · Platform
      </h1>

      <p role="status">
        {message}
      </p>

      {data && (
        <>
          <nav className="flex flex-wrap gap-4 text-cyan-200">
            {links.map(
              ([label, url]) => (
                <Link
                  key={url}
                  href={url}
                >
                  {label}
                </Link>
              )
            )}

            <Link href="/signin">
              {t("signIn")}
            </Link>
          </nav>

          <form
            onSubmit={save}

            className="glass-panel space-y-4 p-6"
          >
            <h2>
              Service settings ·
              Revision {data.revision}
            </h2>

            <p>
              Maintenance pauses customer
              portal access, onboarding,
              catalogue and demos.

              Marketing pages and admin
              access stay open.

              Billing and workers continue.
            </p>

            <fieldset
              disabled={
                busy ||
                (
                  data.settings.ownerOnly &&
                  !data.owner
                )
              }

              className="space-y-4"
            >
              {keys.map(k => (
                <label
                  key={k}

                  className="block"
                >
                  <input
                    type="checkbox"

                    name={k}

                    defaultChecked={
                      data.settings[k]
                    }

                    disabled={
                      k === "ownerOnly" &&
                      !data.owner
                    }
                  />

                  {" "}

                  {options[k]}
                </label>
              ))}

              <label>
                Reason for changes

                <textarea
                  className="block w-full rounded-xl bg-slate-950 p-3"

                  name="reason"

                  required

                  maxLength={500}
                />
              </label>

              <button className="rounded-xl bg-cyan-200 px-4 py-2 font-bold text-slate-950">
                {t("save")}
              </button>
            </fieldset>
          </form>

          <article className="glass-panel space-y-4 break-words p-6">
            <h2>
              Recent activity · SAST
            </h2>

            <p>
              Latest 20 platform changes
              and up to 10 events from
              each other section.
            </p>

            {data.partial && (
              <p>
                Some audit records are
                unavailable. Check
                database indexes.
              </p>
            )}

            {!data.partial &&
              !data.events.length && (
                <p>
                  No activity recorded.
                </p>
              )}

            {data.events.map(
              (v, i) => (
                <div
                  key={i}

                  className="border-t border-white/20 pt-3"
                >
                  <strong>
                    {v.source}

                    {" "}· {v.action}

                    {" "}· {v.target}
                  </strong>

                  <p>
                    {new Date(
                      v.at
                    ).toLocaleString(
                      locale,

                      {
                        timeZone:
                          "Africa/Johannesburg"
                      }
                    )}

                    {" "}· {v.actor}
                  </p>

                  {v.detail && (
                    <p>
                      {v.detail}
                    </p>
                  )}
                </div>
              )
            )}
          </article>
        </>
      )}
    </section>
  );
}
