"use client";

import {
  useState,
  useEffect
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
   MERCHANT PAYMENT CONNECTION DASHBOARD
   ========================================== */

type Project = {
  id: string;
  title: string;
  test: boolean;
};

type Status = {
  variable: string;
  webhook: string;
  active: boolean;
  version: string;
  mode: "live" | "test" | "missing";
};

/* ==========================================
   CUSTOMER AUTHENTICATION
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

  return user ? (
    <Panel
      key={user.uid}
      user={user}
    />
  ) : null;
}

/* ==========================================
   MERCHANT CONNECTION PANEL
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
     MERCHANT CONNECTION ACTIONS
     ======================================== */

  async function run(
    action: string,
    site = project
  ) {
    if (busy) {
      return;
    }

    /* CONFIRM ACTIVATION */

    if (
      action === "activate" &&
      !window.confirm(
        "Have you confirmed the merchant account and configured its webhook? Activate payment links?"
      )
    ) {
      return;
    }

    /* CONFIRM PAYMENT SUSPENSION */

    if (
      action === "pause" &&
      !window.confirm(
        "Pause new links? Existing Paystack links may still accept payments."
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

      /* VERIFY CURRENT CUSTOMER IDENTITY */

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

      const load =
        action === "list";

      /* AUTHENTICATED API REQUEST */

      const res = await fetch(
        load
          ? "/api/portal"
          : "/api/shop/payment",

        {
          method: load
            ? "GET"
            : "POST",

          cache: "no-store",

          headers: {
            Authorization:
              "Bearer " + token,

            "Content-Type":
              "application/json"
          },

          body: load
            ? undefined
            : JSON.stringify({
                project: site,

                action,

                version: status?.version
              })
        }
      );

      const data = await res.json();

      if (!res.ok) {
        throw Error(
          data.message ||
          "Could not load payment settings."
        );
      }

      /* LOAD CUSTOMER WEBSITE PROJECTS */

      if (load) {
        const sites = data.projects.filter(
          (p: Project) => !p.test
        );

        list(sites);

        if (!sites.length) {
          say(
            "No production projects found."
          );
        }
      } else {
        show(data);
      }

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
     DASHBOARD BUTTON STYLE
     ======================================== */

  const button = `
    rounded-lg
    bg-cyan-200
    px-4
    py-2
    font-semibold
    text-slate-950
    disabled:opacity-50
  `;

  /* ========================================
     MERCHANT PAYMENT INTERFACE
     ======================================== */

  return (
    <details
      className="
        mx-auto
        max-w-5xl
        rounded-xl
        border
        border-slate-700
        bg-slate-950
        p-5
        text-white
        print:hidden
      "
    >
      <summary
        className="
          cursor-pointer
          font-semibold
          text-cyan-200
        "
      >
        Shop payments · Paystack
      </summary>

      <fieldset
        disabled={busy}
        className="
          mt-4
          min-w-0
          space-y-4
        "
      >
        <p>
          Choose a live shop. Order requests
          work without online payments.
        </p>

        {/* LOAD WEBSITE PROJECTS */}

        <button
          type="button"
          className={button}
          onClick={() =>
            run("list", "")
          }
        >
          Load websites
        </button>

        {/* WEBSITE SELECTION */}

        {!!projects.length && (
          <select
            aria-label="Merchant website"
            value={project}
            className="
              block
              w-full
              rounded-lg
              bg-slate-800
              p-3
            "
            onChange={e =>
              run(
                "status",
                e.target.value
              )
            }
          >
            <option value="">
              Choose website
            </option>

            {projects.map(p => (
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

        {/* REFRESH MERCHANT CONNECTION */}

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

        {/* STATUS AND ERROR MESSAGES */}

        <p role="status">
          {busy
            ? "Checking…"
            : message}
        </p>

        {/* ==================================
            MERCHANT ACCOUNT INFORMATION
            ================================== */}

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

            {/* SERVER CONFIGURATION DETAILS */}

            <p>
              Have the deployment administrator
              configure this server variable for
              your own account. Never send a
              secret key through chat or email.
            </p>

            <code
              className="
                block
                break-all
                text-cyan-200
              "
            >
              {status.variable}
            </code>

            {/* MERCHANT WEBHOOK ADDRESS */}

            <p>
              Configure this webhook in the
              matching Paystack environment.
              Check for an existing integration
              before changing any webhook.
            </p>

            <code
              className="
                block
                break-all
                text-cyan-200
              "
            >
              {status.webhook ||
                "HTTPS payment origin required"}
            </code>

            {/* CONNECTION INFORMATION */}

            <p>
              Activation checks API access.
              Confirm the settlement account
              and test webhook delivery
              separately.
            </p>

            {/* ACTIVATE OR RECHECK PAYMENTS */}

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

            {/* TEMPORARILY SUSPEND PAYMENTS */}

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
          </>
        )}

        {/* CUSTOMER ORDER MANAGEMENT */}

        <a
          href="/customer-portal/orders/history"
          className="
            block
            text-cyan-200
            underline
          "
        >
          Manage orders →
        </a>
      </fieldset>
    </details>
  );
}
