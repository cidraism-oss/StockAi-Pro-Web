"use client";

import Link from "next/link";

import {
  useEffect,
  useState
} from "react";

import {
  onAuthStateChanged
} from "firebase/auth";

import {
  clientAuth
} from "../../../lib/clientAuth";

import {
  useLanguage
} from "../../../i18n/Language";

type Amount = {
  records: number;
  cents: number;
};

type Report = {
  now: number;

  profiles: number;

  subscriptions: number;

  orders: number;

  liveOrders: number;

  pending: number;

  open: number;

  demoCount: number;

  paid: number;

  mrr: Amount;

  once: Amount;

  months: {
    start: number;
    added: number;
    revenue: Amount;
  }[];
};

export default function Overview() {
  const {
    t,
    locale,
    number,
    money
  } = useLanguage();

  const [report, setReport] =
    useState<Report | null>(null);

  const [error, setError] =
    useState("");

  useEffect(() => {
    let version = 0;

    try {
      const auth = clientAuth();

      if (!auth) {
        setError(
          "Accounts are offline."
        );

        return;
      }

      const stop = onAuthStateChanged(
        auth,
        async user => {
          const id = ++version;

          setReport(null);

          setError("");

          if (!user) {
            location.replace(
              "/signin"
            );

            return;
          }

          try {
            const res = await fetch(
              "/api/admin/overview",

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

            if (version !== id) {
              return;
            }

            if (res.status === 403) {
              setError(
                "Administrator access required."
              );

              return;
            }

            if (!res.ok) {
              throw Error();
            }

            const data =
              await res.json();

            if (version === id) {
              setReport(data);
            }
          } catch {
            if (version === id) {
              setError(
                "Report unavailable. Check the connection and database indexes."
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
      setError(
        "Accounts are offline."
      );
    }
  }, []);

  if (!report) {
    return (
      <section className="mx-auto max-w-xl p-8">
        <p role="status">
          {error || t("loading")}
        </p>

        {error && (
          <Link href="/signin">
            {t("signIn")} →
          </Link>
        )}
      </section>
    );
  }

  const r = report;

  const amount = (v: Amount) =>
    v.records
      ? money(v.cents / 100)
      : "—";

  const zone =
    "Africa/Johannesburg";

  const month =
    new Intl.DateTimeFormat(
      locale,
      {
        month: "short",
        year: "2-digit",
        timeZone: zone
      }
    );

  const cards = [
    [
      "Customer profiles",

      number(r.profiles),

      "All registered profiles"
    ],

    [
      "Active subscriptions",

      number(r.subscriptions),

      "All modes"
    ],

    [
      "Monthly recurring revenue",

      amount(r.mrr),

      number(
        r.subscriptions -
        r.mrr.records
      ) + " subscriptions excluded"
    ],

    [
      "Once-off receipts",

      amount(r.once),

      number(
        r.paid -
        r.once.records
      ) + " successful payments excluded"
    ],

    [
      "Project purchases",

      number(r.orders),

      number(r.liveOrders) +
        " marked live"
    ],

    [
      "Demo registrations",

      number(r.demoCount),

      "This month"
    ],

    [
      "Open support tickets",

      number(r.open),

      "Awaiting resolution"
    ],

    [
      "Pending quotations",

      number(r.pending),

      "Awaiting your decision"
    ]
  ];

  return (
    <section className="mx-auto max-w-6xl space-y-6 px-6 py-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="gradient-text text-4xl font-black">
          {t("dashboard")}
        </h1>

        <button
          className="rounded-xl border border-cyan-300/40 p-3"

          onClick={() =>
            location.reload()
          }
        >
          Refresh
        </button>
      </header>

      <p>
        Snapshot ·{" "}

        {new Date(
          r.now
        ).toLocaleString(
          locale,
          {
            timeZone: zone
          }
        )}

        {" "}SAST
      </p>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map(
          ([title, value, detail]) => (
            <article
              key={title}
              className="glass-panel space-y-3 p-5"
            >
              <h2>
                {title}
              </h2>

              <p className="break-words text-2xl font-bold text-cyan-200">
                {value}
              </p>

              <p className="text-sm text-slate-300">
                {detail}
              </p>
            </article>
          )
        )}
      </div>

      <Link
        className="inline-block rounded-xl bg-cyan-200 px-5 py-3 font-semibold text-slate-950"
        href="/admin-portal"
      >
        Review pending quotations →
      </Link>

      <div className="grid gap-5 lg:grid-cols-2">
        {[false, true].map(
          finance => {
            const max = Math.max(
              1,

              ...r.months.map(m =>
                finance
                  ? m.revenue.cents
                  : m.added
              )
            );

            return (
              <article
                className="glass-panel space-y-4 p-5"
                key={String(finance)}
              >
                <h2 className="text-xl font-bold">
                  {finance
                    ? "Gross receipts"
                    : "New customer profiles"}
                </h2>

                {r.months.map(m => (
                  <div key={m.start}>
                    <div className="flex flex-wrap justify-between gap-2">
                      <span>
                        {month.format(
                          m.start
                        )}
                      </span>

                      <strong>
                        {finance
                          ? amount(
                              m.revenue
                            )
                          : number(
                              m.added
                            )}
                      </strong>
                    </div>

                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-white/10">
                      <div
                        className={
                          finance
                            ? "h-full bg-cyan-300"
                            : "h-full bg-violet-400"
                        }

                        style={{
                          width:
                            (
                              100 *
                              (
                                finance
                                  ? m.revenue.cents
                                  : m.added
                              )
                            ) /
                            max +
                            "%"
                        }}
                      />
                    </div>
                  </div>
                ))}
              </article>
            );
          }
        )}
      </div>

      <p className="text-sm text-slate-300">
        Financial totals include only
        live ZAR records with separate
        amounts in cents.

        A dash means no qualifying
        records.

        Gross receipts use payment dates
        before refunds and fees.

        Once-off receipts cover all time.

        The last month is still in progress.
      </p>
    </section>
  );
}
