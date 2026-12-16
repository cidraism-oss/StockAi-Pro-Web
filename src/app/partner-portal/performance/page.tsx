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

type Stats = {
  issued: number;

  activated: number;

  unused: number;

  active: number;

  expired: number;

  suspended: number;

  converted: number;

  revenue: number;

  commission: number;

  missing: boolean;
};

type Report = {
  admin: boolean;

  company?: string;

  now: number;

  finance: boolean;

  total: Stats;

  outlets: {
    name: string;

    enabled: boolean;

    stats: Stats;
  }[];

  months: {
    label: string;

    stats: Stats;
  }[];
};

async function load(
  user: User,

  email = ""
): Promise<Report> {
  const res = await fetch(
    "/api/partners/performance",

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
    throw Error(
      res.status === 404
        ? "Partner not found."
        : res.status === 403
          ? "An active partner or administrator account is required."
          : "Report unavailable. Please retry."
    );
  }

  return res.json();
}

export default function Performance() {
  const {
    t,
    locale,
    number,
    money
  } = useLanguage();

  const [data, setData] =
    useState<Report | null>(
      null
    );

  const [owner, setOwner] =
    useState("");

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

        setData(null);

        setOwner("");

        if (!user) {
          location.replace(
            "/signin"
          );

          return;
        }

        try {
          const result = await load(
            user
          );

          if (
            current === version
          ) {
            setOwner(user.uid);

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

  async function search(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    const user =
      clientAuth()?.currentUser;

    if (
      !user ||
      user.uid !== owner ||
      busy
    ) {
      return;
    }

    const email = String(
      new FormData(
        e.currentTarget
      ).get("email") || ""
    );

    lock(true);

    say("");

    setData(previous =>
      previous
        ? {
            ...previous,

            company: undefined
          }
        : null
    );

    try {
      const result = await load(
        user,
        email
      );

      if (
        clientAuth()?.currentUser ===
        user
      ) {
        setData(result);
      }
    } catch (e) {
      if (
        clientAuth()?.currentUser ===
        user
      ) {
        say(
          e instanceof Error
            ? e.message
            : "Lookup failed."
        );
      }
    } finally {
      lock(false);
    }
  }

  const panel =
    "glass-panel space-y-3 break-words p-5";

  const btn =
    "rounded-xl border border-cyan-300/40 px-4 py-2 text-cyan-200";

  const rate = (
    a: number,
    b: number
  ) =>
    b
      ? (
          100 * a / b
        ).toFixed(1) + "%"
      : "—";

  function summary(s: Stats) {
    return (
      <>
        <p>
          Issued{" "}

          {number(s.issued)}

          {" "}· Activated{" "}

          {number(s.activated)}

          {" "}· Activation rate{" "}

          {rate(
            s.activated,
            s.issued
          )}
        </p>

        <p>
          Unused{" "}

          {number(s.unused)}

          {" "}· Trial window open{" "}

          {number(s.active)}

          {" "}· Expired{" "}

          {number(s.expired)}

          {" "}· Suspended{" "}

          {number(s.suspended)}
        </p>

        {data?.finance && (
          <>
            <p>
              Paid conversions{" "}

              {number(s.converted)}

              {" "}· Conversion rate{" "}

              {rate(
                s.converted,
                s.activated
              )}
            </p>

            <p>
              Net receipts{" "}

              {money(
                s.revenue / 100
              )}

              {" "}· Commission{" "}

              {s.missing
                ? "Incomplete"
                : money(
                    s.commission / 100
                  )}
            </p>
          </>
        )}
      </>
    );
  }

  return (
    <section className="mx-auto max-w-6xl space-y-5 p-6">
      <h1 className="gradient-text text-4xl font-black">
        Partner performance
      </h1>

      <p role="status">
        {busy
          ? t("loading")
          : message}
      </p>

      {data?.admin && (
        <form
          onSubmit={search}

          className="flex flex-wrap gap-3 print:hidden"
        >
          <input
            type="email"

            required

            name="email"

            aria-label="Partner email"

            placeholder="Partner sign-in email"

            className="rounded-xl bg-slate-950 p-3"
          />

          <button
            className={btn}

            disabled={busy}
          >
            View partner
          </button>
        </form>
      )}

      {data?.company && (
        <>
          <article className={panel}>
            <h2 className="text-2xl font-bold">
              {data.company}
            </h2>

            <p>
              {new Date(
                data.now
              ).toLocaleString(
                locale,

                {
                  timeZone:
                    "Africa/Johannesburg"
                }
              )}

              {" "}SAST
            </p>

            {summary(data.total)}

            {!data.finance && (
              <p>
                No verified live ZAR
                charges recorded.

                Financial and conversion
                figures unavailable.
              </p>
            )}
          </article>

          <h2 className="text-xl font-bold">
            Outlet comparison
          </h2>

          {!data.outlets.length && (
            <p>
              No outlets registered.
            </p>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            {data.outlets.map(
              (o, i) => (
                <article
                  className={panel}

                  key={i}
                >
                  <h3 className="font-bold text-cyan-200">
                    {o.name}

                    {" "}·{" "}

                    {o.enabled
                      ? "Enabled"
                      : "Paused or archived"}
                  </h3>

                  {summary(o.stats)}
                </article>
              )
            )}
          </div>

          <article className={panel}>
            <h2 className="text-xl font-bold">
              Monthly activity · SAST
            </h2>

            <div className="overflow-x-auto">
              <table className="w-full whitespace-nowrap text-left">
                <thead>
                  <tr>
                    {[
                      "Month",
                      "Issued",
                      "Activated",
                      "First paid",
                      "Net receipts",
                      "Commission"
                    ].map(h => (
                      <th
                        className="p-2"

                        key={h}
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>

                <tbody>
                  {data.months.map(
                    ({
                      label,
                      stats: s
                    }) => (
                      <tr
                        className="border-t border-white/15"

                        key={label}
                      >
                        {[
                          label,

                          number(
                            s.issued
                          ),

                          number(
                            s.activated
                          ),

                          data.finance
                            ? number(
                                s.converted
                              )
                            : "—",

                          data.finance
                            ? money(
                                s.revenue /
                                100
                              )
                            : "—",

                          !data.finance
                            ? "—"
                            : s.missing
                              ? "Incomplete"
                              : money(
                                  s.commission /
                                  100
                                )
                        ].map(
                          (v, i) => (
                            <td
                              key={i}

                              className="p-2"
                            >
                              {v}
                            </td>
                          )
                        )}
                      </tr>
                    )
                  )}
                </tbody>
              </table>
            </div>

            <p>
              Each licence counts once
              at first payment.

              Refunds reduce receipts
              and commission.

              The current month is
              still in progress.
            </p>
          </article>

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
    </section>
  );
}
