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

type Report = {
  mode: string;

  at: number;

  markup: number | null;

  wallet: {
    wallets: number;

    orders: number;

    paid: number;

    available: number;

    held: number;

    used: number;

    provider: number;

    spread: number;

    difference: number;
  } | null;

  storage: {
    count: number;

    bytes: number;
  } | null;

  builds: {
    jobs: number;

    tokens: number;

    cost: number;
  } | null;
};

const money = (
  cents: number
) =>
  (
    cents / 100
  ).toLocaleString(
    "en-ZA",

    {
      style: "currency",

      currency: "ZAR"
    }
  );

function Metrics({
  values
}: {
  values: Record<
    string,
    string | number
  >;
}) {
  return (
    <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {Object.entries(values).map(
        ([name, value]) => (
          <div
            key={name}
            className="glass-panel p-4"
          >
            <dt>
              {name}
            </dt>

            <dd className="text-xl text-cyan-200">
              {value}
            </dd>
          </div>
        )
      )}
    </dl>
  );
}

function Summary({
  user
}: {
  user: User;
}) {
  const [report, show] =
    useState<Report | null>(null);

  const [busy, lock] =
    useState(false);

  const [notice, say] =
    useState("");

  async function load(
    mode: "test" | "live"
  ) {
    if (busy) {
      return;
    }

    lock(true);

    say("");

    show(null);

    try {
      const res = await fetch(
        "/api/admin/usage-summary?mode=" +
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
          "StockAI-Pro owner access required."
        );
      }

      if (!res.ok) {
        throw Error();
      }

      const data: Report =
        await res.json();

      if (data.mode !== mode) {
        throw Error();
      }

      show(data);

    } catch {
      say(
        "Could not load usage. Please retry."
      );

    } finally {
      lock(false);
    }
  }

  const r = report;

  const w = r?.wallet;

  const b = r?.builds;

  const s = r?.storage;

  return (
    <section className="mx-auto max-w-6xl space-y-5 p-6 text-white">
      <h2 className="text-2xl">
        AI credits and Website costs
      </h2>

      <p>
        All recorded dates. These buttons
        affect this summary only. The
        request history below uses live
        accounts.
      </p>

      <fieldset
        disabled={busy}

        className="flex flex-wrap gap-3"
      >
        <button
          className="rounded border border-cyan-400 p-3"

          onClick={() => load("test")}
        >
          Test summary
        </button>

        <button
          className="rounded border border-cyan-400 p-3"

          onClick={() => load("live")}
        >
          Live summary
        </button>
      </fieldset>

      <p role="status">
        {busy
          ? "Calculating totals…"
          : notice}
      </p>

      {r && (
        <>
          <h3 className="text-xl text-cyan-200">
            {r.mode === "test"
              ? "Test transactions"
              : "Live accounts"}

            {" "}·{" "}

            {new Date(
              r.at
            ).toLocaleString(
              "en-ZA",

              {
                timeZone:
                  "Africa/Johannesburg"
              }
            )}

            {" "}SAST
          </h3>

          <p>
            Current chat markup{" "}

            {r.markup === null
              ? "unavailable"
              : r.markup + "%"}
          </p>

          {w
            ? (
                <>
                  <Metrics
                    values={{
                      "Credit wallets":
                        w.wallets,

                      "Paid orders":
                        w.orders,

                      "Paid top-ups":
                        money(w.paid),

                      "Available credits":
                        money(w.available),

                      "Reserved credits":
                        money(w.held),

                      "Settled charges":
                        money(w.used),

                      "Recorded provider cost":
                        money(w.provider),

                      "Gross credit spread":
                        money(w.spread),

                      "Effective markup":
                        w.provider
                          ? (
                              100 *
                              w.spread /
                              w.provider
                            ).toFixed(2) + "%"
                          : "No cost recorded"
                    }}
                  />

                  <p>
                    Spread equals settled
                    charges less recorded
                    provider cost. It excludes
                    fees, taxes, hosting and
                    build costs. Top-ups fund
                    wallets and are counted
                    separately.
                  </p>

                  {w.difference !== 0 && (
                    <p className="text-amber-300">
                      Recheck the wallet ledger.

                      {" "}Paid orders less
                      available, reserved and
                      used credits equal{" "}

                      {money(w.difference)}.

                      {" "}Refresh after pending
                      payments finish.
                    </p>
                  )}
                </>
              )

            : (
                <p>
                  Wallet totals unavailable.
                  Check records and database
                  indexes.
                </p>
              )}

          <h3 className="text-xl">
            Website demo jobs
          </h3>

          {b
            ? (
                <Metrics
                  values={{
                    "Jobs across all states":
                      b.jobs,

                    "Recorded tokens":
                      b.tokens.toLocaleString(
                        "en-ZA"
                      ),

                    "Recorded AI cost":
                      money(b.cost)
                  }}
                />
              )

            : (
                <p>
                  Build totals unavailable.
                </p>
              )}

          <h3 className="text-xl">
            Demo package storage
          </h3>

          {s
            ? (
                <p>
                  {s.count} packages

                  {" "}·{" "}

                  {s.bytes.toLocaleString(
                    "en-ZA"
                  )} bytes

                  {" "}(
                  {(
                    s.bytes / 1048576
                  ).toFixed(2)} MiB)

                  {" "}of recorded package
                  content. Database overhead,
                  other files and hosting
                  capacity are excluded.
                </p>
              )

            : (
                <p>
                  Package totals unavailable.
                  Check records and database
                  indexes.
                </p>
              )}
        </>
      )}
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
      {user && (
        <Summary
          key={user.uid}
          user={user}
        />
      )}

      {children}
    </>
  );
}
