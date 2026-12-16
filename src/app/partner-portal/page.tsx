"use client";

import Link from "next/link";

import {
  useEffect,
  useState,
  type FormEvent
} from "react";

import {
  onAuthStateChanged,
  signOut,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "../../lib/clientAuth";

import {
  useLanguage
} from "../../i18n/Language";

type Profile = {
  id: string;

  company: string;

  name: string;

  phone: string;

  country: string;

  type: string;

  reason: string;

  status: string;

  tier: string;

  revision: number;

  stores: {
    id: string;

    name: string;

    location: string;

    active: boolean;
  }[];
};

type Result = {
  admin: boolean;

  email?: string;

  profile?: Profile;

  next?: string;

  items?: {
    id: string;

    company: string;

    email: string;

    status: string;
  }[];
};

async function call(
  user: User,

  body: object
): Promise<Result> {
  const res = await fetch(
    "/api/partners",

    {
      method: "POST",

      cache: "no-store",

      headers: {
        Authorization:
          "Bearer " +
          (await user.getIdToken()),

        "Content-Type":
          "application/json"
      },

      body: JSON.stringify(body)
    }
  );

  if (!res.ok) {
    throw Error(
      res.status === 409
        ? "Record changed or requires review. Refresh before retrying."
        : res.status === 403
          ? "Access restricted or applications paused."
          : res.status === 400
            ? "Check all required fields."
            : "Request not confirmed. Refresh to check your account."
    );
  }

  return res.json();
}

async function open(
  user: User,

  id?: string
) {
  const result = await call(
    user,

    {
      action: "open",

      id
    }
  );

  return result.admin && !id
    ? call(user, {
        action: "list"
      })
    : result;
}

export default function PartnerPortal() {
  const { t } = useLanguage();

  const [data, setData] =
    useState<Result | null>(null);

  const [owner, setOwner] =
    useState("");

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState(t("loading"));

  const p = data?.profile;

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
        const current = ++version;

        setData(null);

        setOwner("");

        if (!user) {
          say(
            "Sign in and verify your email, then return to Partners."
          );

          return;
        }

        setOwner(user.uid);

        try {
          const result = await open(
            user
          );

          if (
            current === version
          ) {
            setData(result);

            say("");
          }
        } catch (e) {
          if (
            current === version
          ) {
            say(
              e instanceof Error
                ? e.message
                : "Unavailable"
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

  async function run(
    action: string,

    fields: Record<string, unknown> = {}
  ) {
    const user =
      clientAuth()?.currentUser;

    if (
      !user ||
      user.uid !== owner ||
      busy
    ) {
      return;
    }

    lock(true);

    say("");

    let saved = false;

    try {
      let result: Result;

      if (
        action === "list" ||
        action === "open"
      ) {
        result = await call(
          user,

          {
            action,

            ...fields
          }
        );
      } else {
        await call(user, {
          ...fields,

          action,

          id: p?.id,

          revision: p?.revision
        });

        saved = true;

        result = await open(
          user,
          p?.id
        );
      }

      if (
        clientAuth()?.currentUser ===
        user
      ) {
        setData(result);

        say(
          saved
            ? "Saved."
            : ""
        );
      }
    } catch (e) {
      if (
        clientAuth()?.currentUser ===
        user
      ) {
        say(
          saved
            ? "Saved. Refresh to reload."
            : e instanceof Error
              ? e.message
              : "Request not confirmed."
        );
      }
    } finally {
      lock(false);
    }
  }

  function submit(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    const action = (
      e.nativeEvent as SubmitEvent
    ).submitter?.getAttribute(
      "value"
    );

    if (
      !action ||
      (
        data?.admin &&
        !confirm(
          action +
            " · " +
            p?.company +
            "?"
        )
      )
    ) {
      return;
    }

    void run(
      action,

      Object.fromEntries(
        new FormData(
          e.currentTarget
        )
      )
    );
  }

  const input =
    "block w-full rounded-xl bg-slate-950 p-3";

  const btn =
    "rounded-xl border border-cyan-300/40 px-4 py-2 text-cyan-200";

  const panel =
    "glass-panel space-y-4 break-words p-5";

  return (
    <section className="mx-auto max-w-4xl space-y-5 p-6">
      <nav className="flex flex-wrap gap-4 text-cyan-200">
        <Link href="/partners">
          {t("partners")}
        </Link>

        {data?.admin && (
          <Link href="/admin">
            {t("admin")}
          </Link>
        )}

        {owner ? (
          <button
            onClick={() =>
              signOut(
                clientAuth()!
              ).catch(() =>
                say("Sign out failed.")
              )
            }
          >
            {t("signOut")}
          </button>
        ) : (
          <Link href="/signin">
            {t("signIn")}
          </Link>
        )}
      </nav>

      <h1 className="gradient-text text-4xl font-black">
        {t("partner")}
      </h1>

      <p role="status">
        {busy
          ? t("loading")
          : message}
      </p>

      {data && (
        <fieldset
          disabled={busy}

          className="min-w-0 space-y-5"
        >
          {data.admin && !p && (
            <>
              <h2>
                Partner applications
                and accounts
              </h2>

              {!data.items?.length && (
                <p>
                  No applications in this view.
                </p>
              )}

              {data.items?.map(r => (
                <button
                  key={r.id}

                  className={
                    panel +
                    " block w-full text-left"
                  }

                  onClick={() =>
                    run("open", {
                      id: r.id
                    })
                  }
                >
                  {r.company}

                  {" "}· {r.email}

                  {" "}· {r.status}
                </button>
              ))}

              {data.next && (
                <button
                  className={btn}

                  onClick={() =>
                    run("list", {
                      after: data.next
                    })
                  }
                >
                  Next 20 →
                </button>
              )}
            </>
          )}

          {!data.admin && !p && (
            <form
              className={panel}

              onSubmit={submit}
            >
              <h2>
                Business application ·{" "}
                {data.email}
              </h2>

              <label>
                Company

                <input
                  className={input}

                  name="company"

                  required

                  maxLength={150}
                />
              </label>

              <label>
                Contact name

                <input
                  className={input}

                  name="name"

                  required

                  maxLength={100}
                />
              </label>

              <label>
                Phone

                <input
                  className={input}

                  type="tel"

                  name="phone"

                  required

                  maxLength={32}
                />
              </label>

              <label>
                Country

                <input
                  className={input}

                  name="country"

                  required

                  maxLength={80}
                />
              </label>

              <label>
                Business type

                <select
                  className={input}

                  name="type"
                >
                  {[
                    "Retail",
                    "Reseller",
                    "Consultant",
                    "Distributor",
                    "Other"
                  ].map(s => (
                    <option key={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Describe your customers
                and distribution plans

                <textarea
                  className={input}

                  name="reason"

                  required

                  maxLength={1500}

                  rows={5}
                />
              </label>

              <button
                className={btn}

                value="apply"
              >
                Submit application
              </button>
            </form>
          )}

          {p && (
            <>
              {data.admin && (
                <button
                  className={btn}

                  onClick={() =>
                    run("list")
                  }
                >
                  ← All accounts
                </button>
              )}

              <article className={panel}>
                <h2 className="text-xl font-bold">
                  {p.company}

                  {" "}· {p.status}
                </h2>

                <p>
                  {p.type}

                  {" "}· {p.country}

                  {" "}· {p.tier}
                </p>

                <p>
                  {p.name}

                  {" "}· {data.email}

                  {" "}· {p.phone}
                </p>

                <p className="whitespace-pre-wrap">
                  {p.reason}
                </p>
              </article>

              {data.admin &&
                p.status !== "rejected" && (
                  <form
                    key={p.revision}

                    className={panel}

                    onSubmit={submit}
                  >
                    <label>
                      Private decision reason

                      <textarea
                        className={input}

                        name="note"

                        required

                        maxLength={500}
                      />
                    </label>

                    {(
                      p.status === "pending"
                        ? [
                            "approve",
                            "reject"
                          ]
                        : p.status === "active"
                          ? ["suspend"]
                          : ["restore"]
                    ).map(a => (
                      <button
                        className={btn}

                        key={a}

                        value={a}
                      >
                        {a}
                      </button>
                    ))}
                  </form>
                )}

              {!data.admin &&
                p.status === "active" && (
                  <form
                    key={p.revision}

                    className={panel}

                    onSubmit={submit}
                  >
                    <label>
                      Outlet name

                      <input
                        className={input}

                        name="storeName"

                        required

                        maxLength={120}
                      />
                    </label>

                    <label>
                      Location

                      <input
                        className={input}

                        name="location"

                        required

                        maxLength={200}
                      />
                    </label>

                    <button
                      className={btn}

                      value="add"
                    >
                      Add outlet
                    </button>
                  </form>
                )}

              {p.stores.map(s => (
                <article
                  className={panel}

                  key={s.id}
                >
                  <p>
                    {s.name}

                    {" "}· {s.location}

                    {" "}·{" "}

                    {s.active
                      ? "Enabled"
                      : "Paused"}
                  </p>

                  {!data.admin && (
                    <button
                      className={btn}

                      onClick={() =>
                        run("toggle", {
                          store: s.id
                        })
                      }
                    >
                      {s.active
                        ? "Pause outlet"
                        : "Enable outlet"}
                    </button>
                  )}
                </article>
              ))}
            </>
          )}
        </fieldset>
      )}
    </section>
  );
}
