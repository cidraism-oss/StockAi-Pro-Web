"use client";

import {
  useEffect,
  useState,
  type FormEvent
} from "react";

import {
  onAuthStateChanged
} from "firebase/auth";

import {
  clientAuth
} from "../../../lib/clientAuth";

const labels: Record<string, string> = {
  salary: "Salary",
  commission: "Commission",
  gross: "Gross pay",
  paye: "Estimated PAYE",
  uif: "Employee UIF",
  net: "Estimated net before prior payments",
  employerUIF: "Employer UIF",
  sdl: "Employer SDL",
  employerCost: "Employer cost",
  payouts: "Recorded payouts for reconciliation",
  output: "Output VAT",
  input: "Input VAT",
  difference: "Output less input"
};

export default function Accounting() {
  const [uid, setUid] = useState("");

  const [busy, setBusy] = useState(false);

  const [error, setError] = useState("");

  const [report, setReport] = useState<{
    title: string;
    data: Record<string, number>;
  }>();

  useEffect(() => {
    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,
        user => {
          setUid(user?.uid ?? "");
          setReport(undefined);
        }
      );
    }
  }, []);

  async function run(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    const form = new FormData(
      event.currentTarget
    );

    setBusy(true);
    setReport(undefined);
    setError("");

    try {
      const auth = clientAuth();

      const token =
        await auth?.currentUser?.getIdToken();

      if (!token) {
        throw Error("Sign in first");
      }

      const res = await fetch(
        "/api/admin/accounting",
        {
          method: "POST",
          body: form,
          headers: {
            Authorization: "Bearer " + token
          }
        }
      );

      const data = await res.json();

      if (!res.ok) {
        throw Error(data.error);
      }

      if (auth?.currentUser?.uid === uid) {
        setReport({
          data,
          title:
            form.get("mode") === "vat"
              ? "VAT worksheet"
              : "Draft payslip · " +
                form.get("rep") +
                " · " +
                form.get("month")
        });
      }
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Request failed"
      );
    } finally {
      setBusy(false);
    }
  }

  const field = (
    name: string,
    label: string,
    type = "text"
  ) => (
    <label className="block">
      {label}

      <input
        className="block w-full rounded bg-slate-800 p-2"
        name={name}
        type={type}
        required
      />
    </label>
  );

  return (
    <main className="mx-auto max-w-5xl p-6 text-white print:text-black">
      <h1 className="text-3xl">
        StockAI-Pro · Accounting
      </h1>

      {!uid ? (
        <p>
          Owner sign-in and Firebase configuration
          required.
        </p>
      ) : (
        <div
          className="my-6 grid gap-5 md:grid-cols-2 print:hidden"
          onChange={() => setReport(undefined)}
        >
          <form onSubmit={run}>
            <fieldset
              disabled={busy}
              className="space-y-3 rounded-xl bg-slate-950 p-5"
            >
              <legend>
                Monthly employee estimate · 2027 tax year
              </legend>

              <input
                type="hidden"
                name="mode"
                value="employee"
              />

              {field("rep", "Rep ID")}

              {field(
                "month",
                "Ledger month",
                "month"
              )}

              {field(
                "salary",
                "Basic salary (R)"
              )}

              {field(
                "uif",
                "Verified UIF-liable remuneration (R)"
              )}

              {field(
                "sdl",
                "Verified SDL-liable amount (R, zero if exempt)"
              )}

              <label>
                Age at tax year end

                <select
                  required
                  name="age"
                  className="block bg-slate-800 p-2"
                >
                  <option value="">
                    Select
                  </option>

                  <option value="1">
                    Under 65
                  </option>

                  <option value="2">
                    65–74
                  </option>

                  <option value="3">
                    75+
                  </option>
                </select>
              </label>

              <p>
                Full month only. Excludes directives,
                benefits, credits and year-to-date
                adjustments.
              </p>

              <button className="text-cyan-200">
                Preview payslip
              </button>
            </fieldset>
          </form>

          <form onSubmit={run}>
            <fieldset
              disabled={busy}
              className="space-y-3 rounded-xl bg-slate-950 p-5"
            >
              <legend>
                VAT · Registered vendors only
              </legend>

              <input
                type="hidden"
                name="mode"
                value="vat"
              />

              <p>
                Enter VAT-inclusive standard-rated
                totals for the same period.
              </p>

              {field(
                "sales",
                "Sales (R)"
              )}

              {field(
                "purchases",
                "Fully claimable purchases with tax invoices (R)"
              )}

              <button className="text-cyan-200">
                Estimate VAT at 15%
              </button>
            </fieldset>
          </form>
        </div>
      )}

      {error && (
        <p role="alert">
          {error}
        </p>
      )}

      {uid && report && (
        <section>
          <h2 className="text-xl">
            {report.title}
          </h2>

          <p>
            Estimate only. Reconcile before payment
            or filing.
          </p>

          {report.data.entries === 0 && (
            <strong>
              No matching ledger records.
              Verify rep ID and month.
            </strong>
          )}

          {Object.entries(labels).map(
            ([key, label]) =>
              key in report.data && (
                <div
                  key={key}
                  className="flex justify-between border-b py-2"
                >
                  <span>
                    {label}
                  </span>

                  <span>
                    {(
                      report.data[key] / 100
                    ).toLocaleString("en-ZA", {
                      style: "currency",
                      currency: "ZAR"
                    })}
                  </span>
                </div>
              )
          )}

          <button
            className="mt-4 print:hidden"
            onClick={() => window.print()}
          >
            Print draft
          </button>
        </section>
      )}
    </main>
  );
}
