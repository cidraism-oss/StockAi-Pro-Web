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
} from "../../../../lib/clientAuth";

type State = {
  closed: boolean;

  version: number;

  log: {
    at: number;
    by: string;
    action: string;
    ref?: string;
    id?: string;
    reason?: string;
  }[];
};

const url =
  "/api/admin/accounting/journal";

const box =
  "block rounded bg-slate-800 p-2";

export default function Layout({
  children
}: {
  children: React.ReactNode;
}) {
  const [user, set] =
    useState<User | null>(null);

  useEffect(() => {
    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,
        set
      );
    }
  }, []);

  return (
    <>
      {user && (
        <Controls
          user={user}
          key={user.uid}
        />
      )}

      {children}
    </>
  );
}

function Controls({
  user
}: {
  user: User;
}) {
  const [month, select] =
    useState("");

  const [state, show] =
    useState<State>();

  const [busy, wait] =
    useState(false);

  const [message, tell] =
    useState("");

  async function run(
    form: HTMLFormElement,
    action: string
  ) {
    const data = Object.fromEntries(
      new FormData(form)
    );

    if (!month) {
      return tell(
        "Select a journal month"
      );
    }

    if (
      action !== "load" &&
      !confirm(
        action === "reverse"
          ? "Reverse manual entry " +
            data.ref +
            " on " +
            data.date +
            "?"
          : action +
            " journal month " +
            month +
            "?"
      )
    ) {
      return;
    }

    wait(true);

    tell("");

    let note = "";

    try {
      const headers = {
        Authorization:
          "Bearer " +
          await user.getIdToken(),

        "Content-Type":
          "application/json"
      };

      if (action !== "load") {
        const post = await fetch(
          url,

          {
            method: "POST",

            headers,

            body: JSON.stringify({
              ...data,

              month,

              action,

              version: state?.version
            })
          }
        );

        const result = await post.json();

        if (!post.ok) {
          throw Error(result.error);
        }

        note =
          result.result +
          ". Run reports again to refresh. ";
      }

      const res = await fetch(
        url +
          "?controls=1&month=" +
          month,

        {
          headers,

          cache: "no-store"
        }
      );

      const info = await res.json();

      if (!res.ok) {
        throw Error(info.error);
      }

      show(info);

      tell(note);
    } catch (e) {
      show(undefined);

      tell(
        note +
          (
            e instanceof Error
              ? e.message
              : "Reload before retrying"
          )
      );
    } finally {
      wait(false);
    }
  }

  return (
    <details
      className="
        mx-auto
        max-w-6xl
        p-6
        text-white
        print:hidden
      "
    >
      <summary
        className="
          cursor-pointer
          text-cyan-200
        "
      >
        Journal locks, reversals and activity
      </summary>

      <form
        onSubmit={e => {
          e.preventDefault();

          const button = (
            e.nativeEvent as SubmitEvent
          ).submitter as HTMLButtonElement | null;

          if (button) {
            void run(
              e.currentTarget,
              button.value
            );
          }
        }}
      >
        <fieldset
          disabled={busy}
          className="space-y-4 py-4"
        >
          <label>
            Journal month

            <input
              type="month"
              className={box}
              value={month}
              onChange={e => {
                select(e.target.value);

                show(undefined);

                tell("");
              }}
            />
          </label>

          <button value="load">
            Load journal status
          </button>

          {state && (
            <section
              key={
                state.version +
                ":" +
                state.log[0]?.at
              }
              className="space-y-3"
            >
              <p>
                {month}

                {" · "}

                {state.closed
                  ? "Closed"
                  : "Open"}

                {" · "}

                Journal only
              </p>

              <label>
                Reason

                <input
                  className={box}
                  name="reason"
                  maxLength={200}
                />
              </label>

              <button
                value={
                  state.closed
                    ? "reopen"
                    : "close"
                }
              >
                {state.closed
                  ? "Reopen journal"
                  : "Close journal"}
              </button>

              {!state.closed && (
                <>
                  <label>
                    Original manual reference

                    <input
                      className={box}
                      name="ref"
                    />
                  </label>

                  <label>
                    Reversal date within selected month

                    <input
                      className={box}
                      type="date"
                      name="date"
                    />
                  </label>

                  <button value="reverse">
                    Reverse entire manual entry
                  </button>
                </>
              )}

              <h3>
                Latest 30 actions in this month
              </h3>

              {state.log.map(
                (x, i) => (
                  <p
                    key={i}
                    className="break-all"
                  >
                    {new Date(
                      x.at
                    ).toLocaleString(
                      "en-ZA",

                      {
                        timeZone:
                          "Africa/Johannesburg"
                      }
                    )}

                    {" · "}

                    {x.action}

                    {" "}

                    {x.ref}

                    {" "}

                    {x.id}

                    {" · "}

                    {x.by}

                    {" · "}

                    {x.reason}
                  </p>
                )
              )}
            </section>
          )}
        </fieldset>
      </form>

      <p role="status">
        {busy
          ? "Checking…"
          : message}
      </p>
    </details>
  );
}
