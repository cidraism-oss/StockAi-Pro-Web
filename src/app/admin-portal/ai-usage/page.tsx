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

type Row = {
  at: number;

  model: string;

  cost: number | null;

  charge: number | null;

  status: string;
};

const money = (
  cents: number | null
) =>
  cents === null

    ? "Unknown"

    : "R" +
      (cents / 100).toFixed(4);

export default function Usage() {
  const [rows, setRows] =
    useState<Row[]>([]);

  const [message, setMessage] =
    useState(
      "Checking account…"
    );

  const [refresh, setRefresh] =
    useState(0);

  useEffect(() => {
    const auth =
      clientAuth();

    if (!auth) {
      setMessage(
        "Sign-in unavailable."
      );

      return;
    }

    let version = 0;

    const unsubscribe =
      onAuthStateChanged(
        auth,

        async user => {
          const current =
            ++version;

          setRows([]);

          if (!user) {
            setMessage(
              "Sign in as owner."
            );

            return;
          }

          setMessage(
            "Loading usage…"
          );

          try {
            const res =
              await fetch(
                "/api/admin/ai-usage",

                {
                  cache:
                    "no-store",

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

            const data =
              await res.json();

            if (version === current) {
              setRows(
                data.rows
              );

              setMessage(
                data.rows.length

                  ? ""

                  : "No live assistant requests in this sample."
              );
            }
          } catch {
            if (version === current) {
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

  const paired =
    rows.filter(
      r =>
        r.charge !== null &&
        r.cost !== null
    );

  const margin =
    paired.reduce(
      (sum, r) =>
        sum +
        r.charge! -
        r.cost!,

      0
    );

  return (
    <main className="mx-auto max-w-5xl space-y-5 p-6 text-white">
      <h1 className="text-3xl font-semibold">
        Assistant usage
      </h1>

      <p>
        Live conversations from the
        latest 100 request records.
        Estimates use saved token rates.
        Build costs, tax, infrastructure
        and payment fees are excluded.
      </p>

      <button
        className="rounded bg-cyan-300 px-4 py-2 text-black"

        onClick={() =>
          setRefresh(
            n => n + 1
          )
        }
      >
        Refresh
      </button>

      {message ? (
        <p role="status">
          {message}
        </p>
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-3">
            <p className="rounded-xl bg-slate-900 p-4">
              Customer charges

              <br />

              {money(
                rows.reduce(
                  (s, r) =>
                    s +
                    (r.charge ?? 0),

                  0
                )
              )}
            </p>

            <p className="rounded-xl bg-slate-900 p-4">
              Known provider estimates

              <br />

              {money(
                rows.reduce(
                  (s, r) =>
                    s +
                    (r.cost ?? 0),

                  0
                )
              )}
            </p>

            <p className="rounded-xl bg-slate-900 p-4">
              Gross contribution on
              matched records

              <br />

              {paired.length

                ? money(margin)

                : "Unavailable"}
            </p>
          </div>

          <p>
            {paired.length} of {rows.length}
            {" "}records have both figures.
            Unknown costs may include
            interrupted provider calls.
          </p>

          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr>
                  {[
                    "Requested",
                    "Model",
                    "Status",
                    "Estimated cost",
                    "Charged"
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
                {rows.map(
                  (r, i) => (
                    <tr
                      key={i}

                      className="border-t border-slate-700"
                    >
                      <td className="p-2">
                        {new Date(
                          r.at
                        ).toLocaleString(
                          "en-ZA"
                        )}
                      </td>

                      <td>
                        {r.model}
                      </td>

                      <td>
                        {r.status}
                      </td>

                      <td>
                        {money(r.cost)}
                      </td>

                      <td>
                        {money(r.charge)}
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  );
}
