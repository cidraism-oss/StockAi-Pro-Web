"use client";

import {
  useEffect,
  useState
} from "react";

import {
  onAuthStateChanged
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

/* ==========================================
   STOCKAI-PRO AI EXPENDITURE DASHBOARD
   ========================================== */

type Row = {
  at: number | null;
  model: string;
  cost: number | null;
  status: string;
};

type Chat = Row & {
  charge: number | null;
};

type Build = Row & {
  provider: string;
  task: string;
};

type Report = {
  rows: Chat[];
  builds: Build[] | null;
};

/* CURRENCY FORMATTING */

const money = (
  n: number | null
) =>
  n === null
    ? "Unknown"
    : "R" + (n / 100).toFixed(4);

const total = (
  values: (number | null)[]
) => {
  const known = values.filter(
    (v): v is number => v !== null
  );

  return known.length
    ? money(
        known.reduce(
          (a, b) => a + b,
          0
        )
      )
    : "Unavailable";
};

/* ==========================================
   REUSABLE USAGE TABLE
   ========================================== */

function Table({
  rows,
  build = false
}: {
  rows: (Chat | Build)[];
  build?: boolean;
}) {
  if (!rows.length) {
    return (
      <p>
        No matching records in this sample.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left">
        <thead>
          <tr>
            {[
              "Requested (SAST)",
              "Model",
              "Status",
              "Estimated cost",
              build
                ? "Provider / task"
                : "Charged"
            ].map(h => (
              <th
                key={h}
                className="p-2"
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>

        <tbody>
          {rows.map((r, i) => (
            <tr
              key={i}
              className="border-t border-slate-700"
            >
              <td className="p-2">
                {r.at === null
                  ? "Unknown"
                  : new Date(
                      r.at
                    ).toLocaleString(
                      "en-ZA",
                      {
                        timeZone:
                          "Africa/Johannesburg"
                      }
                    )}
              </td>

              <td>{r.model}</td>

              <td>{r.status}</td>

              <td>{money(r.cost)}</td>

              <td>
                {"charge" in r
                  ? money(r.charge)
                  : r.provider + " / " + r.task}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/* ==========================================
   SUPER ADMIN USAGE DASHBOARD
   ========================================== */

export default function Usage() {
  const [
    data,
    setData
  ] = useState<Report | null>(null);

  const [
    message,
    setMessage
  ] = useState("Checking account…");

  const [
    refresh,
    setRefresh
  ] = useState(0);

  useEffect(() => {
    const auth = clientAuth();

    if (!auth) {
      setMessage("Sign-in unavailable.");
      return;
    }

    let version = 0;

    const unsubscribe =
      onAuthStateChanged(
        auth,

        async user => {
          const current = ++version;

          setData(null);

          if (!user) {
            setMessage("Sign in as owner.");
            return;
          }

          setMessage("Loading usage…");

          try {
            const res = await fetch(
              "/api/admin/ai-usage",

              {
                cache: "no-store",

                headers: {
                  Authorization:
                    "Bearer " +
                    await user.getIdToken()
                }
              }
            );

            if (!res.ok) {
              throw Error();
            }

            const report = await res.json();

            if (!Array.isArray(report.rows)) {
              throw Error();
            }

            if (current === version) {
              setData({
                rows: report.rows,
                builds: report.builds ?? null
              });

              setMessage("");
            }
          } catch {
            if (current === version) {
              setMessage(
                "Check owner access and reporting configuration."
              );
            }
          }
        }
      );

    return () => {
      version++;
      unsubscribe();
    };
  }, [refresh]);

  const rows = data?.rows ?? [];

  const paired = rows.filter(
    r =>
      r.charge !== null &&
      r.cost !== null
  );

  const builds = data?.builds;

  return (
    <main className="mx-auto max-w-6xl space-y-5 p-6 text-white">
      <h1 className="text-3xl font-semibold">
        AI usage and costs
      </h1>

      <button
        className="rounded bg-cyan-300 px-4 py-2 text-black"
        onClick={() => setRefresh(n => n + 1)}
      >
        Refresh
      </button>

      {message && (
        <p role="status">
          {message}
        </p>
      )}

      {data && (
        <>
          <h2 className="text-xl font-semibold">
            Live customer assistants
          </h2>

          <p>
            Live records from the latest 100 requests.
            Estimates use saved token rates.
            Tax, infrastructure and payment fees
            are excluded.
          </p>

          <div className="grid gap-3 md:grid-cols-3">
            <p className="rounded-xl bg-slate-900 p-4">
              Known charges
              <br />

              {total(
                rows.map(r => r.charge)
              )}
            </p>

            <p className="rounded-xl bg-slate-900 p-4">
              Known provider estimates
              <br />

              {total(
                rows.map(r => r.cost)
              )}
            </p>

            <p className="rounded-xl bg-slate-900 p-4">
              Matched contribution
              <br />

              {total(
                paired.map(
                  r => r.charge! - r.cost!
                )
              )}
            </p>
          </div>

          <p>
            {paired.length} of {rows.length}
            {" "}records have both amounts.
          </p>

          <Table rows={rows} />

          <h2 className="text-xl font-semibold">
            Development costs
          </h2>

          {builds ? (
            <>
              <p>
                Latest 100 build ledger entries
                across environments. Only tasks
                using the new ledger appear.
                Unknown costs and separate
                planning logs are excluded.
              </p>

              <p>
                Recorded estimates{" "}

                {total(
                  builds.map(r => r.cost)
                )}

                {" "}· Awaiting confirmation{" "}

                {
                  builds.filter(
                    r =>
                      [
                        "review",
                        "pending"
                      ].includes(r.status)
                  ).length
                }
              </p>

              <Table
                rows={builds}
                build
              />
            </>
          ) : (
            <p>
              Development ledger unavailable.
            </p>
          )}
        </>
      )}
    </main>
  );
}
