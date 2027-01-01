"use client";

import {
  useEffect,
  useState
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

import {
  checks,
  csv,
  metrics,
  sast,
  schedules,
  type Activity,
  type Archive,
  type Settings
} from "@/lib/reportView";

import type {
  Kind
} from "@/lib/executiveReports";

/* ==========================================
   STOCKAI-PRO EXECUTIVE REPORT DASHBOARD
   ========================================== */

const base =
  "/api/admin/executive-reports";

const button =
  "rounded-lg bg-cyan-200 px-4 py-2 font-semibold text-slate-950 disabled:opacity-40";

const panel =
  "space-y-4 rounded-xl border border-slate-700 bg-slate-950 p-5";

/* ==========================================
   AUTHENTICATED REPORT REQUESTS
   ========================================== */

async function request<T>(
  user: User,

  path = "",

  body?: object
): Promise<T> {
  const token =
    await user.getIdToken();

  if (
    clientAuth()?.currentUser !== user
  ) {
    throw Error(
      "Sign in again."
    );
  }

  const res = await fetch(
    base + path,

    {
      method:
        body ? "POST" : "GET",

      cache:
        "no-store",

      redirect:
        "error",

      headers: {
        Authorization:
          "Bearer " + token,

        "Content-Type":
          "application/json"
      },

      body:
        body
          ? JSON.stringify(body)
          : undefined
    }
  );

  if (
    clientAuth()?.currentUser !== user ||
    res.status === 403
  ) {
    throw Error(
      "Verified owner access required."
    );
  }

  if (!res.ok) {
    throw Error(
      "Request failed. Refresh to check the saved settings."
    );
  }

  return res.json();
}

/* ==========================================
   EXECUTIVE DASHBOARD
   ========================================== */

function Dashboard({
  user
}: {
  user: User;
}) {
  const [
    config,
    set
  ] = useState<Settings>();

  const [
    enabled,
    choose
  ] = useState<Kind[]>([]);

  const [
    email,
    toggle
  ] = useState(false);

  const [
    page,
    show
  ] = useState<Archive>({
    reports: [],
    more: false
  });

  const [
    index,
    select
  ] = useState(0);

  const [
    activity,
    details
  ] = useState<Activity>();

  const [
    busy,
    lock
  ] = useState(true);

  const [
    notice,
    say
  ] = useState("");

  const [
    reload,
    refresh
  ] = useState(0);

  const entry =
    page.reports[index];

  const r =
    entry?.report;

  /* ========================================
     DISPLAY REPORT COLLECTION
     ======================================== */

  function display(
    data: Archive
  ) {
    show(data);

    select(0);

    details(undefined);
  }

  /* ========================================
     LOAD SAVED REPORTING PREFERENCES
     ======================================== */

  useEffect(
    () => {
      let current = true;

      lock(true);

      say("");

      request<
        Settings &
        Pick<Archive, "reports">
      >(user)
        .then(
          data => {
            if (!current) {
              return;
            }

            set(data);

            choose(
              checks(
                data,
                Date.now()
              )
                .filter(
                  x => x.enabled
                )
                .map(
                  x => x.kind
                )
            );

            toggle(data.email);

            display({
              reports:
                data.reports,

              more:
                data.reports.length === 30
            });
          }
        )
        .catch(
          e => {
            if (current) {
              set(undefined);

              display({
                reports: [],
                more: false
              });

              say(e.message);
            }
          }
        )
        .finally(
          () => {
            if (current) {
              lock(false);
            }
          }
        );

      return () => {
        current = false;
      };
    },

    [
      user,
      reload
    ]
  );

  /* ========================================
     REPORTING OPERATIONS
     ======================================== */

  async function run(
    action:
      | "save"
      | "older"
      | "activity"
  ) {
    if (busy) {
      return;
    }

    lock(true);

    say("");

    try {
      /* ====================================
         SAVE REPORT SCHEDULES
         ==================================== */

      if (action === "save") {
        await request(
          user,

          "",

          {
            enabled,

            email,

            confirm:
              true
          }
        );

        const saved =
          await request<Settings>(
            user
          );

        set(saved);

        say(
          "Reporting preferences saved."
        );
      }

      /* ====================================
         LOAD OLDER REPORTS
         ==================================== */

      else if (
        action === "older"
      ) {
        const last =
          page.reports[
            page.reports.length - 1
          ].report.id;

        const older =
          await request<Archive>(
            user,

            "/archive?before=" +
              encodeURIComponent(last)
          );

        if (older.reports.length) {
          display(older);
        } else {
          show({
            ...page,

            more:
              false
          });

          say(
            "No older reports."
          );
        }
      }

      /* ====================================
         LOAD ADDITIONAL OPERATING STATISTICS
         ==================================== */

      else {
        details(
          await request<Activity>(
            user,

            "/archive?id=" +
              encodeURIComponent(r.id)
          )
        );
      }
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Please retry."
      );
    } finally {
      lock(false);
    }
  }

  /* ========================================
     DOWNLOAD SELECTED REPORT AS CSV
     ======================================== */

  function download() {
    if (
      !entry ||

      clientAuth()?.currentUser !== user
    ) {
      return;
    }

    const link =
      document.createElement("a");

    link.href =
      URL.createObjectURL(
        new Blob(
          [
            csv(
              entry,
              activity
            )
          ],

          {
            type:
              "text/csv;charset=utf-8"
          }
        )
      );

    link.download =
      "StockAI-Pro-" +
      r.id +
      ".csv";

    link.click();

    setTimeout(
      () =>
        URL.revokeObjectURL(
          link.href
        ),

      30000
    );
  }

  /* ========================================
     MAIN DASHBOARD INTERFACE
     ======================================== */

  return (
    <main className="mx-auto max-w-4xl space-y-5 px-5 py-8 text-slate-100">
      <h1 className="text-3xl font-semibold">
        Executive reports
      </h1>

      <button
        className="text-cyan-200 underline"

        disabled={busy}

        onClick={() =>
          refresh(n => n + 1)
        }
      >
        Reload settings and latest reports
      </button>

      <p role="status">
        {busy
          ? "Working…"
          : notice}
      </p>

      {/* REPORTING SCHEDULES */}

      {config && (
        <fieldset
          disabled={busy}
          className={panel}
        >
          <legend className="px-2 text-xl">
            Report schedules
          </legend>

          <p>
            Periods close at midnight in South
            Africa. Processing starts on the
            first scheduler run from 00:01.
            Times below reflect saved settings.
          </p>

          {checks(
            config,
            Date.now()
          ).map(
            ({
              kind,
              label
            }) => (
              <label
                key={kind}

                className="flex flex-wrap items-center justify-between gap-2"
              >
                <span>
                  <input
                    type="checkbox"

                    checked={
                      enabled.includes(kind)
                    }

                    onChange={e =>
                      choose(
                        e.target.checked

                          ? [
                              ...enabled,
                              kind
                            ]

                          : enabled.filter(
                              k => k !== kind
                            )
                      )
                    }
                  />{" "}

                  {schedules[kind]}
                </span>

                <span className="text-sm text-slate-300">
                  {label}
                </span>
              </label>
            )
          )}

          {/* EMAIL DELIVERY SWITCH */}

          <label className="block">
            <input
              type="checkbox"

              checked={email}

              onChange={e =>
                toggle(
                  e.target.checked
                )
              }
            />{" "}

            Email the verified owner
          </label>

          <p>
            {!enabled.length
              ? "All schedules will be off."

              : email
                ? "Save and email reports."

                : "Save reports without emailing."}
          </p>

          <button
            className={button}

            onClick={() =>
              run("save")
            }
          >
            Save schedules
          </button>
        </fieldset>
      )}

      {/* HISTORICAL REPORTS */}

      {config && (
        <fieldset
          disabled={busy}

          className={panel}
        >
          <legend className="px-2 text-xl">
            Saved reports
          </legend>

          {!entry ? (
            <p>
              No reports saved yet.
            </p>
          ) : (
            <>
              <select
                aria-label="Report period"

                className="w-full rounded bg-slate-800 p-3"

                value={index}

                onChange={e => {
                  select(
                    Number(e.target.value)
                  );

                  details(undefined);

                  say("");
                }}
              >
                {page.reports.map(
                  (
                    {
                      report,
                      state
                    },

                    i
                  ) => (
                    <option
                      key={report.id}

                      value={i}
                    >
                      {report.kind}
                      {" · "}
                      {report.label}
                      {" · "}
                      {state}
                    </option>
                  )
                )}
              </select>

              <p>
                Collected {sast(r.at)}
                {" · "}
                {entry.state}
              </p>

              {/* DELIVERY REVIEW WARNING */}

              {entry.state === "review" && (
                <p className="text-amber-200">
                  Delivery uncertain. Check the
                  mail provider before resending.
                </p>
              )}

              {/* FINANCIAL AND OPERATING METRICS */}

              <dl>
                {metrics(
                  r,
                  activity
                ).map(
                  ([
                    label,
                    value
                  ]) => (
                    <div
                      key={label}

                      className="flex justify-between gap-4 border-b border-slate-800 py-3"
                    >
                      <dt>
                        {label}
                      </dt>

                      <dd className="font-mono text-cyan-200">
                        {value}
                      </dd>
                    </div>
                  )
                )}
              </dl>

              <p>
                Recurring value and wallet usage
                are excluded from receipts.
                Unavailable values are not
                counted as zero.
              </p>

              <p>
                {activity

                  ? "Activity queried " +
                    sast(activity.at) +
                    ". Counts may change as records are updated."

                  : "Load activity to include review decisions, purchase records and deployment requests in your export."}
              </p>

              {/* REPORT ACTIONS */}

              <div className="flex flex-wrap gap-3">
                <button
                  className={button}

                  onClick={() =>
                    run("activity")
                  }
                >
                  Load activity
                </button>

                <button
                  className={button}

                  onClick={download}
                >
                  Download CSV
                </button>

                {page.more && (
                  <button
                    className={button}

                    onClick={() =>
                      run("older")
                    }
                  >
                    Older reports
                  </button>
                )}
              </div>
            </>
          )}
        </fieldset>
      )}
    </main>
  );
}

/* ==========================================
   AUTHENTICATION AND ACCOUNT CHANGES
   ========================================== */

export default function Reports() {
  const [
    user,
    set
  ] = useState<User | null>();

  useEffect(
    () => {
      const auth =
        clientAuth();

      if (!auth) {
        set(null);

        return;
      }

      return onAuthStateChanged(
        auth,

        u => set(u)
      );
    },

    []
  );

  if (user === undefined) {
    return (
      <p>
        Checking access…
      </p>
    );
  }

  return user ? (
    <Dashboard
      key={user.uid}
      user={user}
    />
  ) : (
    <a href="/signin">
      Sign in to view reports
    </a>
  );
}
