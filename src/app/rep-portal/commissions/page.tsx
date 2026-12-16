"use client";

import {
  useEffect,
  useState,
  type FormEvent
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

type Row = {
  at: number;

  reference: string;

  category: string;

  cents: number;

  rate: number;

  delta: number;
};

type Statement = {
  admin: boolean;

  month: string;

  email?: string;

  rows?: Row[];

  balance: number;

  paid: number;

  rates: {
    first: number;

    renewal: number;

    revision: number;
  };
};

async function send(
  user: User,
  body: object
) {
  const res = await fetch(
    "/api/commissions",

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

      body: JSON.stringify(body)
    }
  );

  if (!res.ok) {
    throw Error(
      res.status === 404
        ? "Sales representative not found."
        : res.status === 403
          ? "Sales or administrator access required."
          : res.status === 409
            ? "Rates changed. Refresh before editing."
            : "Request failed. Check the details and retry."
    );
  }

  return res.json();
}

export default function Commissions() {
  const {
    t,
    money,
    date
  } = useLanguage();

  const [data, setData] =
    useState<Statement | null>(
      null
    );

  const [owner, setOwner] =
    useState("");

  const [message, say] =
    useState(t("loading"));

  const [busy, lock] =
    useState(false);

  const rand = (n: number) =>
    money(n / 100);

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
          const result = await send(
            user,

            {
              action: "statement"
            }
          );

          if (version === id) {
            setOwner(user.uid);

            setData(result);

            say("");
          }
        } catch (e) {
          if (version === id) {
            say(
              e instanceof Error
                ? e.message
                : "Unable to load."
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

  async function submit(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    const user =
      clientAuth()?.currentUser;

    if (
      !data ||
      !user ||
      user.uid !== owner ||
      busy
    ) {
      return;
    }

    const form = new FormData(
      e.currentTarget
    );

    const change = form.has(
      "first"
    );

    const first = Math.round(
      Number(form.get("first")) *
      100
    );

    const renewal = Math.round(
      Number(form.get("renewal")) *
      100
    );

    if (
      change &&
      !confirm(
        "Apply " +
          first / 100 +
          "% first and " +
          renewal / 100 +
          "% recurring to future postings?"
      )
    ) {
      return;
    }

    lock(true);

    say("");

    try {
      if (change) {
        await send(user, {
          action: "rates",

          first,

          renewal,

          reason:
            form.get("reason"),

          revision:
            data.rates.revision
        });

        if (
          clientAuth()?.currentUser ===
          user
        ) {
          location.reload();
        }
      } else {
        const result = await send(
          user,

          {
            action: "statement",

            email:
              form.get("email"),

            month:
              form.get("month")
          }
        );

        if (
          clientAuth()?.currentUser ===
          user
        ) {
          setData(result);
        }
      }
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Request failed."
      );
    } finally {
      lock(false);
    }
  }

  const input =
    "block rounded-xl bg-slate-950 p-3 text-white";

  const btn =
    "rounded-xl border border-cyan-300/40 p-3 text-cyan-200";

  const rows = data?.rows ?? [];

  const earned = rows.reduce(
    (n, r) =>
      r.category === "payout"
        ? n
        : n + r.delta,

    0
  );

  const paid = rows.reduce(
    (n, r) =>
      r.category === "payout"
        ? n + r.cents
        : n,

    0
  );

  return (
    <section className="mx-auto max-w-5xl space-y-5 p-6">
      <h1 className="gradient-text text-4xl font-bold">
        Sales commissions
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
          <p>
            Current rates · First{" "}

            {data.rates.first / 100}%

            {" "}· Renewal{" "}

            {data.rates.renewal / 100}%
          </p>

          {data.admin && (
            <details className="glass-panel p-5 print:hidden">
              <summary>
                Change rates for all representatives
              </summary>

              <form
                className="space-y-3"

                onSubmit={submit}
              >
                <label>
                  First payment %

                  <input
                    className={input}

                    name="first"

                    type="number"

                    min="0"

                    max="100"

                    step="0.01"

                    defaultValue={
                      data.rates.first /
                      100
                    }

                    required
                  />
                </label>

                <label>
                  Renewal %

                  <input
                    className={input}

                    name="renewal"

                    type="number"

                    min="0"

                    max="100"

                    step="0.01"

                    defaultValue={
                      data.rates.renewal /
                      100
                    }

                    required
                  />
                </label>

                <label>
                  Reason

                  <input
                    className={input}

                    name="reason"

                    required

                    maxLength={500}
                  />
                </label>

                <button className={btn}>
                  {t("save")}
                </button>
              </form>
            </details>
          )}

          <form
            className="flex flex-wrap items-end gap-3 print:hidden"

            onSubmit={submit}
          >
            {data.admin && (
              <label>
                Representative email

                <input
                  className={input}

                  name="email"

                  type="email"

                  required
                />
              </label>
            )}

            <label>
              Statement month

              <input
                className={input}

                type="month"

                name="month"

                defaultValue={
                  data.month
                }

                required
              />
            </label>

            <button className={btn}>
              View statement
            </button>
          </form>

          {data.rows && (
            <>
              <h2 className="break-words text-xl font-bold">
                {data.email}

                {" "}· {data.month}

                {" "}· SAST
              </h2>

              <article className="glass-panel space-y-2 p-5">
                <p>
                  Net commission this month ·{" "}
                  {rand(earned)}
                </p>

                <p>
                  Payouts this month ·{" "}
                  {rand(paid)}
                </p>

                <p>
                  All-time payouts ·{" "}
                  {rand(data.paid)}
                </p>

                <p>
                  Current balance across all months ·{" "}
                  {rand(data.balance)}
                </p>
              </article>

              {!rows.length && (
                <p>
                  No recorded entries
                  for this month.
                </p>
              )}

              {rows.map((r, i) => (
                <article
                  className="glass-panel break-words p-4"

                  key={i}
                >
                  <strong>
                    {date(r.at)}

                    {" "}· {r.category}

                    {" "}· {rand(r.delta)}
                  </strong>

                  <p>
                    {r.reference}
                  </p>

                  {r.category !==
                    "payout" && (
                    <p>
                      Eligible amount{" "}

                      {rand(r.cents)}

                      {" "}· {r.rate / 100}%
                    </p>
                  )}
                </article>
              ))}

              <button
                className={
                  btn +
                  " print:hidden"
                }

                onClick={() =>
                  window.print()
                }
              >
                Print or save PDF
              </button>
            </>
          )}
        </fieldset>
      )}
    </section>
  );
}
