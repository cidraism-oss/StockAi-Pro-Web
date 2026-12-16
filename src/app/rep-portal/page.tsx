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

type Lead = {
  id: string;

  name: string;

  contact: string;

  product: string;

  stage: string;

  follow: string;

  note: string;

  repEmail: string;

  revision: number;
};

type Page = {
  admin: boolean;

  items: Lead[];

  next: string;
};

async function request(
  user: User,
  body: object
) {
  const res = await fetch(
    "/api/sales",

    {
      method: "POST",

      cache: "no-store",

      body: JSON.stringify(body),

      headers: {
        "Content-Type":
          "application/json",

        Authorization:
          "Bearer " +
          (await user.getIdToken())
      }
    }
  );

  if (!res.ok) {
    throw Error(
      res.status === 422
        ? "Enter a verified, active sales representative email."
        : res.status === 409
          ? "This lead changed. Refresh before editing."
          : res.status === 403
            ? "Sales or administrator access required."
            : "Request failed. Refresh before retrying."
    );
  }

  return res.json();
}

export default function Sales() {
  const { t } = useLanguage();

  const [page, setPage] =
    useState<Page | null>(null);

  const [owner, setOwner] =
    useState("");

  const [edit, setEdit] =
    useState<Lead | "new" | null>(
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
        const current = ++version;

        setPage(null);

        setEdit(null);

        setOwner("");

        if (!user) {
          location.replace(
            "/signin"
          );

          return;
        }

        setOwner(user.uid);

        try {
          const result =
            await request(user, {
              action: "list"
            });

          if (
            current === version
          ) {
            setPage(result);

            say("");
          }
        } catch (e) {
          if (
            current === version
          ) {
            say(
              e instanceof Error
                ? e.message
                : "Unable to load leads."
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
    after: string,
    change?: object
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
      if (change) {
        await request(
          user,
          change
        );

        saved = true;

        if (
          clientAuth()?.currentUser !==
          user
        ) {
          return;
        }

        setEdit(null);
      }

      const result =
        await request(user, {
          action: "list",

          after
        });

      if (
        clientAuth()?.currentUser ===
        user
      ) {
        setPage(result);

        say(
          saved
            ? "Opportunity saved."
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
              : "Request failed."
        );
      }
    } finally {
      lock(false);
    }
  }

  const lead = edit === "new"
    ? null
    : edit;

  function submit(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    void run("", {
      ...Object.fromEntries(
        new FormData(
          e.currentTarget
        )
      ),

      action: lead
        ? "update"
        : "create",

      id: lead?.id,

      revision:
        lead?.revision
    });
  }

  const input =
    "block w-full rounded-xl border border-white/20 bg-slate-950 p-3";

  const btn =
    "rounded-xl border border-cyan-300/40 px-4 py-2 text-cyan-200";

  return (
    <section className="mx-auto max-w-5xl space-y-5 p-6">
      <header className="flex flex-wrap justify-between gap-4">
        <Link href="/">
          StockAI-Pro
        </Link>

        {page?.admin && (
          <Link href="/admin">
            {t("admin")}
          </Link>
        )}

        {owner && (
          <button
            onClick={() =>
              signOut(
                clientAuth()!
              ).catch(() =>
                say(
                  "Sign out failed."
                )
              )
            }
          >
            {t("signOut")}
          </button>
        )}
      </header>

      <h1 className="gradient-text text-4xl font-bold">
        Sales opportunities
      </h1>

      <p role="status">
        {busy
          ? t("loading")
          : message}
      </p>

      {page && (
        <fieldset
          disabled={busy}
          className="min-w-0 space-y-4"
        >
          {edit ? (
            <form
              className="glass-panel space-y-4 p-5"

              onSubmit={submit}
            >
              <h2>
                {lead
                  ? "Edit opportunity"
                  : "New opportunity"}
              </h2>

              {page.admin && (
                <label>
                  Assigned representative email

                  <input
                    className={input}

                    name="repEmail"

                    type="email"

                    required

                    defaultValue={
                      lead?.repEmail
                    }
                  />
                </label>
              )}

              <label>
                Customer or company

                <input
                  className={input}

                  name="name"

                  required

                  maxLength={150}

                  defaultValue={
                    lead?.name
                  }
                />
              </label>

              <label>
                Contact email or phone

                <input
                  className={input}

                  name="contact"

                  required

                  maxLength={254}

                  defaultValue={
                    lead?.contact
                  }
                />
              </label>

              <label>
                Product or project

                <input
                  className={input}

                  name="product"

                  required

                  maxLength={150}

                  defaultValue={
                    lead?.product
                  }
                />
              </label>

              <label>
                Sales stage

                <select
                  className={input}

                  name="stage"

                  defaultValue={
                    lead?.stage ??
                    "New"
                  }
                >
                  {[
                    "New",
                    "Contacted",
                    "Qualified",
                    "Proposal",
                    "Won",
                    "Lost"
                  ].map(s => (
                    <option key={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                Next follow-up

                <input
                  className={input}

                  type="date"

                  name="follow"

                  defaultValue={
                    lead?.follow
                  }
                />
              </label>

              <label>
                Notes shared with the
                assigned representative

                <textarea
                  className={input}

                  name="note"

                  maxLength={1500}

                  defaultValue={
                    lead?.note
                  }
                />
              </label>

              <button className={btn}>
                {t("save")}
              </button>

              <button
                className={btn}

                type="button"

                onClick={() =>
                  setEdit(null)
                }
              >
                {t("cancel")}
              </button>
            </form>
          ) : (
            <>
              <p>
                {page.admin
                  ? "All representatives"
                  : "Your assigned leads"}

                {" "}· Most recently updated first
              </p>

              <button
                className={btn}

                onClick={() =>
                  setEdit("new")
                }
              >
                + New opportunity
              </button>

              <button
                className={btn}

                onClick={() =>
                  run("")
                }
              >
                Refresh latest
              </button>

              {!page.items.length && (
                <p>
                  No opportunities yet.
                </p>
              )}

              {page.items.map(r => (
                <article
                  className="glass-panel space-y-2 break-words p-5"

                  key={r.id}
                >
                  <h2 className="text-xl font-bold">
                    {r.name}

                    {" "}· {r.stage}
                  </h2>

                  <p>
                    {r.product}

                    {" "}· {r.contact}
                  </p>

                  {page.admin && (
                    <p>
                      Assigned to{" "}
                      {r.repEmail}
                    </p>
                  )}

                  {r.follow && (
                    <p>
                      Follow-up ·{" "}
                      {r.follow}
                    </p>
                  )}

                  <p className="whitespace-pre-wrap">
                    {r.note}
                  </p>

                  <button
                    className={btn}

                    onClick={() =>
                      setEdit(r)
                    }
                  >
                    Edit opportunity
                  </button>
                </article>
              ))}

              {page.next && (
                <button
                  className={btn}

                  onClick={() =>
                    run(page.next)
                  }
                >
                  Next 20 →
                </button>
              )}
            </>
          )}
        </fieldset>
      )}
    </section>
  );
}
