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

type Bill = {
  id: string;
  app: string;
  plan: string;
  seats: number | null;
  reference: string;
  status: string;
  amount: number | null;
  currency: string;
  time: number | null;
};

type Portal = {
  uid: string;
  email: string;
  contactName: string;
  companyName: string;
  phone: string;

  balance: number | null;
  used: number | null;

  subscriptions: Bill[];
  payments: Bill[];

  projects: {
    id: string;
    title: string;
    status: string;
    test: boolean;
    used: number | null;
    limit: number | null;
  }[];

  tickets: {
    id: string;
    message: string;
    status: string;
  }[];
};

async function request(
  user: User,
  form?: FormData
) {
  const res = await fetch("/api/portal", {
    method: form ? "POST" : "GET",

    cache: "no-store",

    headers: {
      Authorization:
        "Bearer " +
        (await user.getIdToken()),

      "Content-Type":
        "application/json"
    },

    body: form
      ? JSON.stringify(
          Object.fromEntries(form)
        )
      : undefined
  });

  if (!res.ok) {
    throw Error(String(res.status));
  }

  return res.json();
}

export default function CustomerPortal() {
  const {
    t,
    date,
    money,
    number
  } = useLanguage();

  const [data, setData] =
    useState<Portal | null>(null);

  const [state, setState] =
    useState("loading");

  const [tab, select] =
    useState(0);

  const [busy, lock] =
    useState(false);

  const [notice, notify] =
    useState("");

  useEffect(() => {
    let version = 0;

    try {
      const auth = clientAuth();

      if (!auth) {
        setState("offline");
        return;
      }

      const stop = onAuthStateChanged(
        auth,
        async user => {
          const current = ++version;

          setData(null);
          notify("");

          if (!user) {
            setState("signin");
            return;
          }

          setState("loading");

          try {
            const result =
              await request(user);

            if (version === current) {
              setData(result);

              const saved =
                location.hash.slice(1);

              if (
                saved === "4" ||
                saved === "5"
              ) {
                select(Number(saved));
              }
            }
          } catch (error) {
            if (version === current) {
              setState(
                error instanceof Error &&
                ["401", "403"].includes(
                  error.message
                )
                  ? "signin"
                  : "error"
              );
            }
          }
        }
      );

      return () => {
        version++;
        stop();
      };
    } catch {
      setState("offline");
    }
  }, []);

  async function submit(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    if (busy) return;

    const form = new FormData(
      e.currentTarget
    );

    const user =
      clientAuth()?.currentUser;

    if (
      !user ||
      user.uid !==
        e.currentTarget.dataset.uid
    ) {
      return location.reload();
    }

    lock(true);
    notify("");

    try {
      await request(user, form);

      location.hash = String(tab);

      location.reload();
    } catch {
      notify(
        "Save could not be confirmed. Refresh before trying again."
      );

      lock(false);
    }
  }

  const panel =
    "glass-panel space-y-3 break-words p-6";

  const input =
    "block w-full rounded-xl border border-white/20 bg-slate-950 p-3";

  const button =
    "rounded-xl bg-cyan-200 px-4 py-2 font-bold text-slate-950 disabled:opacity-50";

  if (!data) {
    return (
      <section
        className={
          panel +
          " mx-auto my-12 max-w-lg"
        }
      >
        <h1>
          {t("customer")}
        </h1>

        <p role="status">
          {state === "loading"
            ? t("loading")
            : state === "offline"
              ? "Accounts are offline."
              : state === "signin"
                ? "Sign in and complete your profile to continue."
                : "Could not load your account. Please refresh."}
        </p>

        <Link href="/signin">
          {t("signIn")} →
        </Link>
      </section>
    );
  }

  const tabs = [
    t("dashboard"),
    t("software"),
    "Projects",
    t("billing"),
    t("support"),
    "Profile"
  ];

  function price(b: Bill) {
    if (
      b.amount === null ||
      !/^[A-Z]{3}$/.test(b.currency)
    ) {
      return "—";
    }

    return money(
      b.amount,
      b.currency
    );
  }

  return (
    <section className="mx-auto max-w-6xl space-y-6 px-4 py-10">
      <header className="flex flex-wrap justify-between gap-4">
        <Link href="/">
          StockAI-Pro
        </Link>

        <button
          onClick={async () => {
            try {
              await signOut(
                clientAuth()!
              );

              location.assign("/signin");
            } catch {
              notify(
                "Sign out failed. Please retry."
              );
            }
          }}
        >
          {t("signOut")}
        </button>
      </header>

      <h1 className="gradient-text break-words text-4xl font-black">
        {data.companyName ||
          data.contactName ||
          data.email}
      </h1>

      <nav className="flex flex-wrap gap-2">
        {tabs.map((label, i) => (
          <button
            key={i}
            disabled={busy}
            aria-pressed={tab === i}
            className={
              tab === i
                ? button
                : "rounded-xl border border-white/20 px-4 py-2"
            }
            onClick={() => {
              select(i);
              notify("");
            }}
          >
            {label}
          </button>
        ))}
      </nav>

      <p role="status">
        {notice}
      </p>

      {tab === 0 && (
        <div className="grid gap-4 sm:grid-cols-2">
          {[
            [
              "Active subscriptions",
              data.subscriptions.filter(
                s => s.status === "active"
              ).length
            ],

            [
              "Projects including tests",
              data.projects.length
            ],

            [
              "AI credits available",
              data.balance
            ],

            [
              "AI credits used",
              data.used
            ]
          ].map(([label, value]) => (
            <article
              key={label}
              className={panel}
            >
              <h2>
                {label}
              </h2>

              <strong className="text-3xl text-cyan-200">
                {typeof value === "number"
                  ? number(value)
                  : "Unavailable"}
              </strong>
            </article>
          ))}
        </div>
      )}

      {tab === 1 && (
        <>
          {!data.subscriptions.length && (
            <p>
              No subscriptions yet.
            </p>
          )}

          {data.subscriptions.map(s => (
            <article
              key={s.id}
              className={panel}
            >
              <h2>
                {s.app} · {s.plan}
              </h2>

              <p>
                {s.status} · {price(s)}
                {" "}· Seats {s.seats ?? "—"}
              </p>
            </article>
          ))}

          <Link
            href="/solutions"
            className="text-cyan-200"
          >
            {t("solutions")} →
          </Link>
        </>
      )}

      {tab === 2 && (
        <>
          {!data.projects.length && (
            <p>
              No linked project purchases yet.
            </p>
          )}

          {data.projects.map(p => (
            <article
              key={p.id}
              className={panel}
            >
              <h2>
                {p.test && "TEST · "}
                {p.title}
              </h2>

              <p>
                {p.status}
              </p>

              <p>
                Revisions used{" "}
                {p.used ?? "—"}

                {" "}· Remaining{" "}

                {p.used !== null &&
                p.limit !== null
                  ? Math.max(
                      0,
                      p.limit - p.used
                    )
                  : "—"}
              </p>
            </article>
          ))}
        </>
      )}

      {tab === 3 && (
        <div className={panel}>
          <h2>
            Payment history
          </h2>

          {!data.payments.length && (
            <p>
              No payments recorded.
            </p>
          )}

          {data.payments.map(p => (
            <p key={p.id}>
              {p.time === null
                ? "—"
                : date(p.time)}

              {" "}· {p.app}

              {" "}· {price(p)}

              {" "}· {p.status}

              {" "}· {p.reference}
            </p>
          ))}

          <p>
            Invoices and statements are
            not available yet.
          </p>
        </div>
      )}

      {tab >= 4 && (
        <form
          key={tab}
          onSubmit={submit}
          className={panel}
          data-uid={data.uid}
        >
          <input
            type="hidden"
            name="action"
            value={
              tab === 4
                ? "support"
                : "profile"
            }
          />

          {tab === 4 ? (
            <label>
              New support request

              <textarea
                className={input}
                name="message"
                required
                maxLength={2000}
                rows={5}
              />
            </label>
          ) : (
            <>
              <p>
                {data.email}
              </p>

              <label>
                Full name

                <input
                  className={input}
                  name="contactName"
                  required
                  maxLength={100}
                  defaultValue={
                    data.contactName
                  }
                />
              </label>

              <label>
                Company

                <input
                  className={input}
                  name="companyName"
                  maxLength={150}
                  defaultValue={
                    data.companyName
                  }
                />
              </label>

              <label>
                Phone

                <input
                  className={input}
                  type="tel"
                  name="phone"
                  maxLength={32}
                  defaultValue={data.phone}
                />
              </label>
            </>
          )}

          <button
            className={button}
            disabled={busy}
          >
            {busy
              ? t("loading")
              : t("save")}
          </button>
        </form>
      )}

      {tab === 4 &&
        data.tickets.map(ticket => (
          <article
            className={panel}
            key={ticket.id}
          >
            <h2>
              {ticket.status}
              {" "}· {ticket.id}
            </h2>

            <p>
              {ticket.message}
            </p>
          </article>
        ))}
    </section>
  );
}
