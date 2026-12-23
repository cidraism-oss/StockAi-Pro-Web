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

/* ==========================================
   WEBSITE UPGRADE MANAGEMENT
   ========================================== */

type Row = {
  owner: string;
  project: string;
  feature: string;
  label: string;
  status: string;
  version: number;
  setup: number | null;
  monthly: number | null;
};

const money = (n: number) =>
  "R" + (n / 100).toFixed(2);

export default function WebsiteUpgrades({
  project
}: {
  project?: string;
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

  return user ? (
    <Panel
      key={JSON.stringify([
        user.uid,
        project
      ])}
      user={user}
      project={project}
    />
  ) : null;
}

function Panel({
  user,
  project
}: {
  user: User;
  project?: string;
}) {
  const [rows, show] =
    useState<Row[]>([]);

  const [next, page] =
    useState("");

  const [current, remember] =
    useState("");

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  async function run(
    after = "",
    row?: Row,
    action = "",
    prices = {}
  ) {
    if (busy) return;

    if (
      action === "accept" &&
      row &&
      !confirm(
        "Accept " +
        row.label +
        " for " +
        money(row.setup!) +
        " once off and " +
        money(row.monthly!) +
        " per month?"
      )
    ) {
      return;
    }

    lock(true);

    say("");

    try {
      const token =
        await user.getIdToken();

      async function post(
        body: object
      ) {
        if (
          clientAuth()?.currentUser?.uid !==
          user.uid
        ) {
          throw Error("Sign in again.");
        }

        const res = await fetch(
          "/api/website-upgrades",
          {
            method: "POST",

            headers: {
              Authorization:
                "Bearer " + token,

              "Content-Type":
                "application/json"
            },

            body: JSON.stringify(body)
          }
        );

        const data = await res.json();

        if (!res.ok) {
          throw Error(
            data.message ||
            "Unable to process request."
          );
        }

        return data;
      }

      if (row) {
        await post({
          owner: row.owner,
          project: row.project,
          feature: row.feature,
          version: row.version,
          action,
          ...prices
        });
      }

      const data = await post({
        action: "list",
        project,
        after
      });

      show(data.rows);

      page(data.next || "");

      remember(after);

      say(
        data.rows.length
          ? row
            ? "Saved."
            : ""
          : "No upgrades to show."
      );

    } catch (e) {
      show([]);

      page("");

      say(
        e instanceof Error
          ? e.message
          : "Refresh to check the request."
      );

    } finally {
      lock(false);
    }
  }

  return (
    <fieldset
      disabled={busy}
      className="
        mx-auto
        max-w-6xl
        space-y-3
        rounded-xl
        border
        border-slate-700
        bg-slate-950
        p-5
        text-white
        print:hidden
      "
    >
      <legend
        className="
          px-3
          text-lg
          font-semibold
          text-cyan-200
        "
      >
        Website upgrades
      </legend>

      <p className="text-sm text-slate-300">
        Acceptance leaves setup pending.
        No automatic charge or activation.
      </p>

      <button
        type="button"
        className="text-cyan-200 underline"
        onClick={() => run()}
      >
        Load or refresh upgrades
      </button>

      <p role="status">
        {busy ? "Working…" : message}
      </p>

      {rows.map(r => {
        const button = (
          action: string,
          label: string
        ) => (
          <button
            type="button"
            className="
              mr-4
              text-cyan-200
              underline
            "
            onClick={() =>
              run(current, r, action)
            }
          >
            {label}
          </button>
        );

        return (
          <div
            key={JSON.stringify([
              r.owner,
              r.project,
              r.feature,
              r.version
            ])}
            className="
              space-y-3
              border-t
              border-slate-700
              py-4
            "
          >
            {!project && (
              <p className="break-all text-sm text-slate-400">
                {r.owner} · {r.project}
              </p>
            )}

            <strong className="text-cyan-100">
              {r.label}
              {" · "}
              {r.status.replaceAll("_", " ")}
            </strong>

            {r.setup !== null && (
              <p className="text-emerald-300">
                {money(r.setup)} once off
                {" · "}
                {money(r.monthly!)} monthly
              </p>
            )}

            {/* CUSTOMER CONTROLS */}

            {project ? (
              <div>
                {[
                  "available",
                  "cancelled",
                  "declined"
                ].includes(r.status) &&
                  button(
                    "request",
                    "Request quote"
                  )}

                {r.status === "quoted" &&
                  button(
                    "accept",
                    "Accept quote"
                  )}

                {[
                  "requested",
                  "quoted"
                ].includes(r.status) &&
                  button(
                    "cancel",
                    "Cancel request"
                  )}
              </div>
            ) : (
              r.status === "requested" && (
                <form
                  className="
                    flex
                    flex-wrap
                    items-end
                    gap-3
                  "
                  onSubmit={e => {
                    e.preventDefault();

                    const f = new FormData(
                      e.currentTarget
                    );

                    const price = (
                      k: string
                    ) =>
                      Math.round(
                        Number(f.get(k)) * 100
                      );

                    void run(
                      current,
                      r,
                      "quote",
                      {
                        setup: price("setup"),
                        monthly: price("monthly")
                      }
                    );
                  }}
                >
                  {[
                    "setup",
                    "monthly"
                  ].map(k => (
                    <label
                      key={k}
                      className="flex flex-col gap-2"
                    >
                      {k} (R)

                      <input
                        required
                        name={k}
                        className="
                          rounded-lg
                          border
                          border-slate-600
                          bg-slate-800
                          p-2
                          text-white
                        "
                        type="number"
                        min="0"
                        max="9999999.99"
                        step="0.01"
                      />
                    </label>
                  ))}

                  <button
                    type="submit"
                    className="
                      rounded-lg
                      bg-cyan-300
                      px-4
                      py-2
                      font-semibold
                      text-slate-950
                    "
                  >
                    Send quote
                  </button>

                  {button(
                    "decline",
                    "Decline"
                  )}
                </form>
              )
            )}
          </div>
        );
      })}

      {next && (
        <button
          type="button"
          className="text-cyan-200 underline"
          onClick={() => run(next)}
        >
          Next page
        </button>
      )}
    </fieldset>
  );
}
