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
   STOCKAI-PRO MERCHANT PAYMENT MANAGEMENT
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
  direct?: boolean;
};

const button = `
  rounded-lg
  bg-cyan-200
  px-4
  py-2
  font-semibold
  text-slate-950
  disabled:opacity-50
`;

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
   MERCHANT PAYMENT SETTINGS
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

  async function run(
    action: string,
    site = project
  ) {
    if (busy) {
      return;
    }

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
      !window.confirm(prompts[action])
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

      /* AUTHENTICATED PAYMENT REQUEST */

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
            method: task
              ? "POST"
              : "GET",

            cache: "no-store",

            headers: {
              Authorization:
                "Bearer " + token,

              "Content-Type":
                "application/json"
            },

            body: task
              ? JSON.stringify({
                  project: site,

                  action: task,

                  version
                })
              : undefined
          }
        );

        const data =
          await res.json();

        if (!res.ok) {
          throw Error(
            data.message ||
            "Refresh payment settings."
          );
        }

        return data;
      }

      /* LOAD MERCHANT WEBSITES */

      if (action === "list") {
        const data =
          await request("portal");

        const sites =
          data.projects.filter(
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

      /* DIRECT CHECKOUT PREFERENCE */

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

      /* LOAD PAYSTACK CONNECTION */

      const data: Status = await request(
        "shop/payment",

        change
          ? "status"
          : action,

        status?.version
      );

      /* LOAD DIRECT CHECKOUT STATUS */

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
          data.direct =
            result.enabled;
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
     MERCHANT DASHBOARD INTERFACE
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

        <button
          type="button"
          className={button}
          onClick={() =>
            run("list", "")
          }
        >
          Load websites
        </button>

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
                {p.title} · {p.id}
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

            <p>
              Have the deployment administrator
              configure this server variable
              for your account. Never send a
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

            <p>
              Configure this webhook in the
              matching Paystack environment.
              Check for existing integrations
              before changing it.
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

            <p>
              Activation checks API access.
              Confirm the settlement account
              and test webhook delivery
              separately.
            </p>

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

            {/* DIRECT CHECKOUT MANAGEMENT */}

            {typeof status.direct ===
              "boolean" && (
              <div
                className="
                  space-y-3
                  rounded-lg
                  bg-slate-900
                  p-4
                "
              >
                <p>
                  Direct checkout ·{" "}

                  {status.direct
                    ? "On"
                    : "Off"}
                </p>

                <p>
                  Use only when every published
                  ZAR price is final and stock
                  is available. This does not
                  reserve inventory or calculate
                  shipping.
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
