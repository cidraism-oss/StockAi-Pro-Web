"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

/* ==========================================
   STOCKAI CORE
   REVISION RECOVERY DASHBOARD
   ========================================== */

type Row = {
  revisionId: string;

  project: string;

  job: string;

  reason: string;

  updated: number;

  receipt?: string;

  attempts?: number;

  round?: number;

  uncertainCost?: boolean;

  canRequestRetry?: boolean;

  previouslyRecovered?: boolean;
};

type Page = {
  rows: Row[];

  next: string | null;
};

type Decision = {
  actor: string;

  at: number;

  reason: string;

  failedAt: number;

  failure: string;

  revisionId: string;

  status: string;
};

/* ==========================================
   DASHBOARD STYLING
   ========================================== */

const button =
  "rounded-lg border border-cyan-400/40 px-4 py-2 text-cyan-100 hover:bg-cyan-900/40";

const field =
  "w-full rounded-lg border border-slate-600 bg-slate-950 p-3";

const card =
  "space-y-3 rounded-xl border border-slate-700 bg-slate-950/90 p-5";

const date = (n: number) =>
  n
    ? new Date(n).toLocaleString("en-ZA")
    : "Unknown";

const errorText = (e: unknown) =>
  e instanceof Error
    ? e.message
    : "Request failed";

/* ==========================================
   AUTHENTICATED API REQUEST
   ========================================== */

async function request<T>(
  user: User,
  path: string,
  body?: object,
  signal?: AbortSignal
): Promise<T> {
  const token =
    await user.getIdToken();

  const res = await fetch(
    "/api/admin/revision-recovery" + path,

    {
      method:
        body ? "POST" : "GET",

      cache: "no-store",

      signal,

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

  const data = await res.json();

  if (!res.ok) {
    throw Error(
      res.status === 403
        ? "Owner access required."
        : data.message ||
          data.error ||
          "Request failed. Refresh before retrying."
    );
  }

  return data;
}

/* ==========================================
   AUTHENTICATION
   ========================================== */

export default function Recovery() {
  const [user, setUser] =
    useState<User | null | undefined>(
      undefined
    );

  useEffect(() => {
    const auth =
      clientAuth();

    if (!auth) {
      setUser(null);

      return;
    }

    return onAuthStateChanged(
      auth,
      setUser
    );
  }, []);

  if (!user) {
    return (
      <p className="p-8">
        {user === undefined
          ? "Checking access…"
          : "Sign in with the owner account."}
      </p>
    );
  }

  return (
    <Dashboard
      key={user.uid}
      user={user}
    />
  );
}

/* ==========================================
   MAIN RECOVERY DASHBOARD
   ========================================== */

function Dashboard({
  user
}: {
  user: User;
}) {
  const [mode, setMode] =
    useState("test");

  const [tab, setTab] =
    useState("hosting");

  const [receipt, setReceipt] =
    useState("");

  const [busy, setBusy] =
    useState(false);

  return (
    <main
      className="
        mx-auto
        max-w-5xl
        space-y-5
        px-5
        py-8
      "
    >
      <div
        className="
          text-sm
          uppercase
          tracking-widest
          text-cyan-300
        "
      >
        StockAI CORE · Website engine
      </div>

      <h1
        className="
          text-3xl
          font-semibold
        "
      >
        Revision recovery
      </h1>

      {/* OPERATING MODE AND NAVIGATION */}

      <div
        className="
          flex
          flex-wrap
          gap-3
        "
      >
        <select
          aria-label="Environment"

          className="
            rounded-lg
            bg-slate-800
            p-2
          "

          disabled={busy}

          value={mode}

          onChange={e => {
            setMode(e.target.value);

            setReceipt("");
          }}
        >
          <option value="test">
            Test
          </option>

          <option value="live">
            Live
          </option>
        </select>

        {[
          "hosting",
          "held",
          "history"
        ].map((t, i) => (
          <button
            key={t}

            disabled={busy}

            aria-pressed={tab === t}

            className={
              button +
              (
                tab === t
                  ? " bg-cyan-900"
                  : ""
              )
            }

            onClick={() =>
              setTab(t)
            }
          >
            {[
              "Hosting failures",

              "Held revisions",

              "Recovery history"
            ][i]}
          </button>
        ))}
      </div>

      {/* LIVE ENVIRONMENT WARNING */}

      {mode === "live" && (
        <p className="text-amber-300">
          Live mode affects customer previews.
        </p>
      )}

      {/* DISPLAY SELECTED MANAGEMENT PANEL */}

      {tab === "history" ? (
        <History
          key={mode}

          user={user}

          mode={mode}

          initial={receipt}
        />
      ) : (
        <Queue
          key={mode + tab}

          user={user}

          mode={mode}

          tab={tab}

          busy={busy}

          lock={setBusy}

          history={r => {
            setReceipt(r);

            setTab("history");
          }}
        />
      )}
    </main>
  );
}

/* ==========================================
   FAILED AND HELD REVISION QUEUE
   ========================================== */

function Queue({
  user,
  mode,
  tab,
  busy,
  lock,
  history
}: {
  user: User;

  mode: string;

  tab: string;

  busy: boolean;

  lock: (v: boolean) => void;

  history: (r: string) => void;
}) {
  const [page, setPage] =
    useState<Page | null>(null);

  const [after, setAfter] =
    useState("");

  const [tick, refresh] =
    useState(0);

  const [selected, select] =
    useState<Row | null>(null);

  const [reason, setReason] =
    useState("");

  const [notice, say] =
    useState("");

  const [problem, fail] =
    useState("");

  const [last, setLast] =
    useState("");

  const posting =
    useRef(false);

  /* ========================================
     AUTOMATIC DASHBOARD REFRESH
     ======================================== */

  useEffect(() => {
    if (
      selected ||
      busy
    ) {
      return;
    }

    const controller =
      new AbortController();

    const {
      signal
    } = controller;

    let timer:
      ReturnType<typeof setTimeout>;

    async function load() {
      try {
        const params =
          new URLSearchParams({
            mode,

            category: tab,

            after
          });

        const data =
          await request<Page>(
            user,

            "?" + params,

            undefined,

            signal
          );

        if (!signal.aborted) {
          setPage(data);

          fail("");
        }

      } catch (e) {
        if (!signal.aborted) {
          fail(errorText(e));

          setPage(null);
        }

      } finally {
        if (!signal.aborted) {
          timer = setTimeout(
            load,
            30000
          );
        }
      }
    }

    void load();

    return () => {
      controller.abort();

      clearTimeout(timer);
    };

  }, [
    user,
    mode,
    tab,
    after,
    tick,
    selected,
    busy
  ]);

  /* ========================================
     PAGINATION AND MANUAL REFRESH
     ======================================== */

  function move(
    cursor: string
  ) {
    setPage(null);

    fail("");

    setAfter(cursor);

    refresh(n => n + 1);
  }

  /* ========================================
     SUBMIT SUPER ADMIN RECOVERY APPROVAL
     ======================================== */

  async function submit(
    e: FormEvent
  ) {
    e.preventDefault();

    if (
      posting.current ||

      !selected?.receipt ||

      !reason.trim()
    ) {
      return;
    }

    posting.current = true;

    lock(true);

    setLast(selected.receipt);

    try {
      const result =
        await request<{
          message: string;
        }>(
          user,

          "",

          {
            action:
              "retry_hosting",

            mode,

            receipt:
              selected.receipt,

            updated:
              selected.updated,

            reason:
              reason.trim()
          }
        );

      say(
        result.message +
        " Hosting completion is still pending."
      );

    } catch (e) {
      say(
        errorText(e) +

        " Check the decision record before trying again."
      );

    } finally {
      posting.current = false;

      lock(false);

      select(null);

      setReason("");

      move("");
    }
  }

  /* ========================================
     DISPLAY REVISION QUEUE
     ======================================== */

  return (
    <>
      <div
        className="
          flex
          flex-wrap
          items-center
          gap-3
        "
      >
        <button
          className={button}

          disabled={
            !!selected || busy
          }

          onClick={() =>
            move(after)
          }
        >
          Refresh
        </button>

        <span
          className="
            text-sm
            text-slate-300
          "
        >
          {selected
            ? "Refresh paused while you review the request."
            : "Refreshes every 30 seconds."}
        </span>
      </div>

      {/* RECOVERY RESULT */}

      {notice && (
        <div
          role="status"
          className={card}
        >
          <p>
            {notice}
          </p>

          <button
            className={button}

            disabled={busy}

            onClick={() =>
              history(last)
            }
          >
            View decision
          </button>
        </div>
      )}

      {/* ERROR MONITORING */}

      {problem && (
        <p
          role="alert"

          className="text-amber-300"
        >
          {problem}
        </p>
      )}

      {!page && !problem && (
        <p>
          Loading revisions…
        </p>
      )}

      {page?.rows.length === 0 && (
        <p>
          {page.next
            ? "No revisions on this page. Check the next page."
            : "No matching revisions on this page."}
        </p>
      )}

      {/* INDIVIDUAL REVISION RECORDS */}

      {page?.rows.map(r => (
        <article
          key={
            r.receipt ??
            r.revisionId
          }

          className={
            card + " break-words"
          }
        >
          <h2
            className="
              text-xl
              font-semibold
            "
          >
            Project {r.project}
          </h2>

          <p className="text-slate-300">
            Job {r.job}
            {" · "}
            {date(r.updated)}
            {" · "}

            {tab === "hosting"
              ? "Hosting attempts " +
                r.attempts
              : "Revision round " +
                (r.round ?? "unknown")}
          </p>

          <p>
            {r.reason.replaceAll(
              "_",
              " "
            )}
          </p>

          {/* AI EXPENDITURE WARNING */}

          {r.uncertainCost && (
            <p className="text-amber-300">
              AI charges may already have
              been incurred. Check provider
              usage before considering
              regeneration.
            </p>
          )}

          <p
            className="
              break-all
              text-sm
              text-slate-400
            "
          >
            Revision {r.revisionId}
          </p>

          {r.receipt && (
            <p
              className="
                break-all
                text-sm
                text-slate-400
              "
            >
              Receipt {r.receipt}
            </p>
          )}

          {/* PREVIOUS ADMIN AUTHORISATION */}

          {r.previouslyRecovered &&
          r.receipt ? (
            <button
              className={button}

              disabled={busy}

              onClick={() =>
                history(r.receipt!)
              }
            >
              View prior decision
            </button>

          ) : r.canRequestRetry &&
            r.receipt ? (
            <button
              className={button}

              disabled={
                !!selected || busy
              }

              onClick={() => {
                select(r);

                say("");

                setReason("");
              }}
            >
              Review retry
            </button>

          ) : (
            <p className="text-amber-200">
              Manual investigation required
            </p>
          )}

          {/* ==================================
              RECOVERY AUTHORISATION FORM
              ================================== */}

          {selected &&
            selected.receipt ===
              r.receipt && (
              <form
                onSubmit={submit}

                className="space-y-3"
              >
                <p>
                  Authorise one additional
                  {" "}{mode} hosting attempt
                  using the approved source.

                  This does not request new
                  AI generation.
                </p>

                <label className="block">
                  Reason for recovery

                  <textarea
                    required

                    maxLength={500}

                    value={reason}

                    disabled={busy}

                    className={field}

                    onChange={e =>
                      setReason(
                        e.target.value
                      )
                    }
                  />
                </label>

                <button
                  className={button}

                  disabled={
                    busy ||
                    !reason.trim()
                  }
                >
                  {busy
                    ? "Submitting…"
                    : "Authorise one retry"}
                </button>

                <button
                  type="button"

                  disabled={busy}

                  className="ml-4"

                  onClick={() =>
                    select(null)
                  }
                >
                  Cancel
                </button>
              </form>
            )}
        </article>
      ))}

      {/* ====================================
          QUEUE PAGINATION
          ==================================== */}

      <div className="flex gap-3">
        {after && (
          <button
            className={button}

            disabled={
              !!selected || busy
            }

            onClick={() =>
              move("")
            }
          >
            First page
          </button>
        )}

        {page?.next && (
          <button
            className={button}

            disabled={
              !!selected || busy
            }

            onClick={() =>
              move(page.next!)
            }
          >
            Next page
          </button>
        )}
      </div>
    </>
  );
}

/* ==========================================
   RECOVERY AUTHORISATION HISTORY
   ========================================== */

function History({
  user,
  mode,
  initial
}: {
  user: User;

  mode: string;

  initial: string;
}) {
  const [receipt, setReceipt] =
    useState(initial);

  const [record, setRecord] =
    useState<Decision | null>(null);

  const [message, setMessage] =
    useState("");

  const [busy, setBusy] =
    useState(false);

  /* RETRIEVE PERMANENT DECISION RECORD */

  async function lookup(
    e: FormEvent
  ) {
    e.preventDefault();

    setBusy(true);

    setRecord(null);

    setMessage("");

    try {
      const params =
        new URLSearchParams({
          mode,

          receipt:
            receipt.trim()
        });

      setRecord(
        await request<Decision>(
          user,

          "/history?" + params
        )
      );

    } catch (e) {
      setMessage(
        errorText(e)
      );

    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={card}>
      <form
        className="space-y-3"

        onSubmit={lookup}
      >
        <label className="block">
          Deployment receipt

          <input
            required

            className={field}

            value={receipt}

            disabled={busy}

            placeholder="package-v1-…"

            onChange={e => {
              setReceipt(
                e.target.value
              );

              setRecord(null);
            }}
          />
        </label>

        <button
          className={button}

          disabled={
            busy ||

            !/^package-v1-[a-f0-9]{64}$/.test(
              receipt.trim()
            )
          }
        >
          {busy
            ? "Checking…"
            : "Look up decision"}
        </button>
      </form>

      <p role="status">
        {message}
      </p>

      {/* DISPLAY RECOVERY AUDIT DETAILS */}

      {record && (
        <div
          className="
            space-y-2
            break-all
          "
        >
          <p>
            Authorised by {record.actor}
            {" · "}
            {date(record.at)}
          </p>

          <p>
            Reason — {record.reason}
          </p>

          <p>
            Failure — {record.failure}
            {" · "}
            {date(record.failedAt)}
          </p>

          <p>
            Current status — {record.status}
          </p>

          <p>
            Revision — {record.revisionId}
          </p>
        </div>
      )}
    </section>
  );
}
