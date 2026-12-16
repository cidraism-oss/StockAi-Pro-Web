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
} from "../../../lib/clientAuth";

import {
  useLanguage
} from "../../../i18n/Language";

type Report = {
  admin: boolean;

  email?: string;

  code: string;

  registered: number;

  converted: number;
};

async function load(
  user: User,

  email = ""
): Promise<Report> {
  const res = await fetch(
    "/api/referrals",

    {
      method: "POST",

      cache: "no-store",

      headers: {
        "Content-Type":
          "application/json",

        Authorization:
          "Bearer " +
          (await user.getIdToken())
      },

      body: JSON.stringify({
        email
      })
    }
  );

  if (!res.ok) {
    throw Error();
  }

  return res.json();
}

export default function Referrals() {
  const {
    t,
    number
  } = useLanguage();

  const [data, setData] =
    useState<Report | null>(
      null
    );

  const [message, say] =
    useState(t("loading"));

  const [busy, lock] =
    useState(false);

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
          const result =
            await load(user);

          if (id === version) {
            setData(result);

            say("");
          }
        } catch {
          if (id === version) {
            say(
              "Check sales access and database settings."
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

  const link = data?.code
    ? location.origin +
      "/r/" +
      data.code
    : "";

  const button =
    "rounded-xl border border-cyan-300/40 px-4 py-2 text-cyan-200";

  return (
    <section className="mx-auto max-w-4xl space-y-5 p-6">
      <h1 className="gradient-text text-4xl font-bold">
        Sales referrals
      </h1>

      <p role="status">
        {busy
          ? t("loading")
          : message}
      </p>

      {data?.admin && (
        <form
          className="flex flex-wrap gap-3"

          onSubmit={async e => {
            e.preventDefault();

            const user =
              clientAuth()?.currentUser;

            if (!user || busy) {
              return;
            }

            const email = String(
              new FormData(
                e.currentTarget
              ).get("email") || ""
            );

            lock(true);

            say("");

            try {
              const result =
                await load(
                  user,
                  email
                );

              if (
                clientAuth()
                  ?.currentUser ===
                user
              ) {
                setData(result);
              }
            } catch {
              say(
                "Lookup failed. Any figures below belong to the previous search."
              );
            } finally {
              lock(false);
            }
          }}
        >
          <input
            className="rounded-xl bg-slate-950 p-3"

            type="email"

            name="email"

            required

            aria-label="Representative email"

            placeholder="Representative email"
          />

          <button
            className={button}

            disabled={busy}
          >
            View referrals
          </button>
        </form>
      )}

      {data?.email && (
        <article className="glass-panel space-y-4 break-words p-6">
          <h2>
            {data.email}
          </h2>

          {link ? (
            <>
              <p className="break-all">
                {link}
              </p>

              <button
                className={button}

                onClick={async () => {
                  try {
                    await navigator
                      .clipboard
                      .writeText(link);

                    say(
                      "Link copied."
                    );
                  } catch {
                    say(
                      "Select and copy the link above."
                    );
                  }
                }}
              >
                Copy referral link
              </button>
            </>
          ) : (
            <p>
              The representative must
              visit this page to
              generate a link.
            </p>
          )}

          <p>
            Registered customers ·{" "}

            {number(
              data.registered
            )}
          </p>

          <p>
            Customers with a qualifying
            payment ·{" "}

            {number(
              data.converted
            )}
          </p>

          <p>
            Conversion ·{" "}

            {data.registered
              ? (
                  100 *
                  data.converted /
                  data.registered
                ).toFixed(1) + "%"
              : "—"}
          </p>
        </article>
      )}
    </section>
  );
}
