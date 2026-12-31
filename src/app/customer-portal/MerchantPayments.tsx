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
   STOCKAI-PRO
   MERCHANT PAYMENT MANAGEMENT
   ========================================== */

type Project = {
  id: string;
  title: string;
  test: boolean;
};

type Status = {
  onboarding?: boolean;

  variable: string;

  webhook: string;

  active: boolean;

  version: string;

  mode: "live" | "test" | "missing";

  direct?: boolean;
};

const button =
  "rounded-lg bg-cyan-200 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50";

/* ==========================================
   AUTHENTICATED MERCHANT DASHBOARD
   ========================================== */

export default function MerchantPayments() {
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

  return user
    ? (
        <Panel
          key={user.uid}
          user={user}
        />
      )
    : null;
}

/* ==========================================
   MERCHANT CONNECTION CONTROL PANEL
   ========================================== */

function Panel({
  user
}: {
  user: User;
}) {
  const [projects, list] =
    useState<Project[]>([]);

  const [project, choose] =
    useState("");

  const [status, show] =
    useState<Status>();

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  /* ========================================
     MERCHANT PAYMENT OPERATIONS
     ======================================== */

  async function run(
    action: string,
    site = project,
    secret?: string
  ) {
    if (busy) return;

    const prompts: Record<string, string> = {
      activate:
        "Have you confirmed the settlement account and configured its webhook? Rechecking also resets direct checkout.",

      pause:
        "Pause new links? Previously issued links may still accept payments.",

      enable:
        "Allow payment before order confirmation for ALL published ZAR products? Confirm stock and that the displayed amount is final, including delivery.",

      disable:
        "Return to seller-confirmed orders? Existing links can remain payable."
    };

    if (
      prompts[action] &&

      !window.confirm(
        prompts[action]
      )
    ) {
      return;
    }

    lock(true);

    say("");

    show(undefined);

    choose(site);

    try {
      if (
        action !== "list" &&
        !site
      ) {
        return;
      }

      /* ====================================
         AUTHENTICATED MERCHANT API REQUEST
         ==================================== */

      async function request(
        path: string,
        task?: string,
        version?: string
      ) {
        const token =
          await user.getIdToken();

        if (
          clientAuth()?.currentUser?.uid !==
          user.uid
        ) {
          throw Error(
            "Sign in again."
          );
        }

        const res = await fetch(
          "/api/" + path,

          {
            method:
              task ? "POST" : "GET",

            cache:
              "no-store",

            headers: {
              Authorization:
                "Bearer " + token,

              "Content-Type":
                "application/json"
            },

            body: task
              ? JSON.stringify({
                  project:
                    site,

                  action:
                    task,

                  version
                })
              : undefined
          }
        );

        const data = await res.json();

        if (!res.ok) {
          throw Error(
            data.message ||
            "Refresh payment settings."
          );
        }

        return data;
      }

      /* ====================================
         LOAD CUSTOMER WEBSITES
         ==================================== */

      if (action === "list") {
        const data = await request(
          "portal"
        );

        const sites = data.projects.filter(
          (p: Project) => !p.test
        );

        list(sites);

        if (!sites.length) {
          say(
            "No production projects found."
          );
        }

        return;
      }

      /* ====================================
         CONNECT MERCHANT PAYSTACK ACCOUNT
         ==================================== */

      if (action === "connect") {
        if (
          clientAuth()?.currentUser?.uid !==
          user.uid
        ) {
          throw Error(
            "Sign in again."
          );
        }

        const res = await fetch(
          "/api/portal/merchant-onboarding",

          {
            method:
              "POST",

            headers: {
              Authorization:
                "Bearer " +
                (await user.getIdToken()),

              "Content-Type":
                "application/json"
            },

            body: JSON.stringify({
              key:
                secret,

              confirm:
                true,

              version:
                status?.version,

              project:
                site
            })
          }
        );

        if (!res.ok) {
          throw Error(
            (await res.json()).message ||
            "Unable to connect Paystack."
          );
        }

        say(
          "Access checked. Set your webhook and confirm your settlement account before activation."
        );

        action = "status";
      }

      /* ====================================
         DIRECT CHECKOUT ACTIVATION
         ==================================== */

      const change =
        action === "enable" ||
        action === "disable";

      if (change) {
        await request(
          "shop/direct",

          action,

          status?.version
        );
      }

      /* ====================================
         RETRIEVE MERCHANT PAYMENT STATUS
         ==================================== */

      const data: Status = await request(
        "shop/payment",

        change
          ? "status"
          : action,

        status?.version
      );

      if (
        data.active &&
        data.mode === "live"
      ) {
        const result = await request(
          "shop/direct",

          "status",

          data.version
        ).catch(() => null);

        if (result) {
          data.direct = result.enabled;
        } else {
          say(
            "Check cart activation and refresh before managing direct checkout."
          );
        }
      }

      show(data);
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Refresh the connection."
      );
    } finally {
      lock(false);
    }
  }

  /* ========================================
     OPEN MERCHANT ONBOARDING FROM EMAIL
     ======================================== */

  useEffect(() => {
    if (
      location.hash === "#merchant-payments"
    ) {
      const el =
        document.getElementById(
          "merchant-payments"
        );

      el?.setAttribute(
        "open",
        ""
      );

      el?.scrollIntoView();

      void run("list", "");
    }
  }, []);

  /* ========================================
     MERCHANT PAYMENT INTERFACE
     ======================================== */

  return (
    <details
      id="merchant-payments"
      className="mx-auto max-w-5xl rounded-xl border border-slate-700 bg-slate-950 p-5 text-white print:hidden"
    >
      <summary className="cursor-pointer font-semibold text-cyan-200">
        Shop payments · Paystack
      </summary>

      <fieldset
        disabled={busy}
        className="mt-4 min-w-0 space-y-4"
      >
        <p>
          Choose a live shop. Order requests
          work without online payments.
        </p>

        <button
          type="button"
          className={button}
          onClick={() => run("list", "")}
        >
          Load websites
        </button>

        {!!projects.length && (
          <select
            aria-label="Merchant website"
            value={project}
            className="block w-full rounded-lg bg-slate-800 p-3"
            onChange={(e) =>
              run(
                "status",
                e.target.value
              )
            }
          >
            <option value="">
              Choose website
            </option>

            {projects.map((p) => (
              <option
                key={p.id}
                value={p.id}
              >
                {p.title}
                {" · "}
                {p.id}
              </option>
            ))}
          </select>
        )}

        {project && (
          <button
            type="button"
            className={button}
            onClick={() =>
              run("status")
            }
          >
            Refresh connection
          </button>
        )}

        <p role="status">
          {busy
            ? "Checking…"
            : message}
        </p>

        {status && (
          <>
            <p>
              Merchant key · {status.mode}
              {" | "}
              Payment links ·{" "}
              {status.active
                ? "Enabled"
                : "Off"}
            </p>

            {/* PAYSTACK ACCOUNT REGISTRATION */}

            <p>
              <a
                className="text-cyan-200 underline"
                href="https://dashboard.paystack.com/"
                rel="noreferrer"
                target="_blank"
              >
                Open Paystack
              </a>{" "}

              to register or complete business
              verification. Never send passwords
              or secret keys by email or chat.
            </p>

            {/* MERCHANT CREDENTIAL CONNECTION */}

            {status.onboarding &&
            !status.active ? (
              <form
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();

                  const form =
                    e.currentTarget;

                  const key = String(
                    new FormData(form)
                      .get("secret")
                  ).trim();

                  form.reset();

                  void run(
                    "connect",
                    project,
                    key
                  );
                }}
              >
                <label>
                  Live Paystack secret key

                  <input
                    className="block w-full rounded-lg bg-slate-800 p-3"
                    type="password"
                    name="secret"
                    autoComplete="off"
                    required
                    maxLength={256}
                  />
                </label>

                <label className="block">
                  <input
                    required
                    type="checkbox"
                  />{" "}

                  I control this merchant account
                  and authorise StockAI-Pro to
                  store this key encrypted for
                  checkout and payment verification.
                </label>

                <button className={button}>
                  Check and save key
                </button>
              </form>
            ) : (
              status.mode === "missing" && (
                <p>
                  Merchant setup is paused.
                  Contact support or continue
                  receiving order requests.
                </p>
              )
            )}

            {/* MERCHANT WEBHOOK CONFIGURATION */}

            <p>
              Configure this webhook in the
              matching Paystack environment.
              Check for existing integrations
              before changing it.
            </p>

            <code className="block break-all text-cyan-200">
              {status.webhook ||
                "HTTPS payment origin required"}
            </code>

            <p>
              Activation checks API access.
              Confirm the settlement account
              and test webhook delivery separately.
            </p>

            {/* PAYMENT ACTIVATION */}

            {status.mode !== "missing" &&
              status.webhook && (
                <button
                  type="button"
                  className={button}
                  onClick={() =>
                    run("activate")
                  }
                >
                  {status.active
                    ? "Recheck access"
                    : "Check access and activate"}
                </button>
              )}

            {/* PAUSE NEW PAYMENT LINKS */}

            {status.active && (
              <button
                type="button"
                className={button}
                onClick={() =>
                  run("pause")
                }
              >
                Pause new links
              </button>
            )}

            {/* DIRECT SHOPPING CHECKOUT */}

            {typeof status.direct === "boolean" && (
              <div className="space-y-3 rounded-lg bg-slate-900 p-4">
                <p>
                  Direct checkout ·{" "}
                  {status.direct
                    ? "On"
                    : "Off"}
                </p>

                <p>
                  Use only when every published
                  ZAR price is final and stock
                  is available. Configured
                  delivery rates are added at
                  checkout. Inventory is not
                  reserved.
                </p>

                <button
                  type="button"
                  className={button}
                  onClick={() =>
                    run(
                      status.direct
                        ? "disable"
                        : "enable"
                    )
                  }
                >
                  {status.direct
                    ? "Turn off direct checkout"
                    : "Enable direct checkout"}
                </button>
              </div>
            )}
          </>
        )}

        {/* MERCHANT ORDER MANAGEMENT */}

        <a
          href="/customer-portal/orders/history"
          className="block text-cyan-200 underline"
        >
          Manage orders →
        </a>
      </fieldset>
    </details>
  );
}
