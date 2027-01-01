"use client";

import {
  useEffect,
  useRef,
  useState
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {
  usePathname
} from "next/navigation";

import {
  clientAuth
} from "@/lib/clientAuth";

/* ==========================================
   STOCKAI-PRO CUSTOMER WEBSITE BILLING
   ========================================== */

type Profile = {
  version: string;
  billingName: string;
  billingAddress: string;
  vatRegistered: boolean | null;
  vatNumber: string;
};

type Plan = {
  id: string;
  host: string | null;
  project: string;
  monthly: number;
  start: number;
  state: string;
  suspended: boolean;
  invoice: string | null;
  domain: string;
  enabled: boolean;
};

/* ==========================================
   SHARED CUSTOMER PORTAL STYLING
   ========================================== */

const field =
  "mt-1 block w-full rounded-xl border border-white/20 bg-slate-900 p-3";

const button =
  "rounded-xl bg-cyan-300 px-5 py-3 font-semibold text-slate-950 disabled:opacity-40";

const panel =
  "space-y-3 rounded-2xl border border-cyan-300/20 bg-slate-950/80 p-5";

const money = (n: number) =>
  "R" + (n / 100).toFixed(2);

/* ==========================================
   AUTHENTICATED CUSTOMER REQUESTS
   ========================================== */

async function api(
  user: User,
  path: string,
  body?: object
) {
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
    "/api/portal/" + path,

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

  const data = await res.json();

  if (
    clientAuth()?.currentUser !== user ||
    res.status === 403
  ) {
    throw Error(
      "Sign in again."
    );
  }

  if (!res.ok) {
    throw Error(
      data.message ||
      data.error ||
      "Please try again."
    );
  }

  return data;
}

/* ==========================================
   MAIN CUSTOMER BILLING COMPONENT
   ========================================== */

export default function WebsiteBilling() {
  const path = usePathname();

  const [
    user,
    set
  ] = useState<User | null>(null);

  useEffect(() => {
    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,
        set
      );
    }
  }, []);

  if (
    !user?.emailVerified ||

    (
      path !== "/customer-portal" &&
      path !== "/brief"
    )
  ) {
    return null;
  }

  return (
    <section
      key={user.uid}

      className="mx-auto max-w-6xl space-y-4 px-6 py-4 text-white print:hidden"
    >
      <Editor user={user} />

      {path === "/customer-portal" && (
        <Renewals user={user} />
      )}
    </section>
  );
}

/* ==========================================
   EXISTING CUSTOMER INVOICE DETAILS
   ========================================== */

function Editor({
  user
}: {
  user: User;
}) {
  const [
    p,
    set
  ] = useState<Profile | null>(null);

  const [busy, lock] = useState(false);

  const [notice, say] = useState("");

  async function request(
    save: boolean
  ) {
    if (busy) return;

    lock(true);
    say("");

    try {
      const result = await api(
        user,

        "website-billing",

        save && p
          ? p
          : undefined
      );

      set(
        save
          ? null
          : result
      );

      if (save) {
        say(
          "Billing details saved. Previously issued invoices stay unchanged."
        );
      }
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Reload billing details."
      );
    } finally {
      lock(false);
    }
  }

  return (
    <div className={panel}>
      <h2 className="text-lg font-semibold">
        Website invoice details
      </h2>

      <p>
        Check your billing address and South
        African VAT status before paying.
      </p>

      <button
        type="button"

        disabled={busy}

        onClick={() => request(false)}

        className="text-cyan-200 underline"
      >
        {p
          ? "Discard changes and reload"
          : "View or edit billing details"}
      </button>

      {p && (
        <form
          onSubmit={e => {
            e.preventDefault();

            void request(true);
          }}
        >
          <fieldset
            disabled={busy}

            className="max-w-xl space-y-4"
          >
            <label className="block">
              Name or company on invoice

              <input
                className={field}

                required

                maxLength={180}

                value={p.billingName}

                onChange={e =>
                  set({
                    ...p,

                    billingName:
                      e.target.value
                  })
                }
              />
            </label>

            <label className="block">
              Billing address

              <textarea
                className={field}

                required

                rows={3}

                maxLength={320}

                value={p.billingAddress}

                onChange={e =>
                  set({
                    ...p,

                    billingAddress:
                      e.target.value
                  })
                }
              />
            </label>

            <label className="block">
              Registered for South African VAT?

              <select
                className={field}

                required

                value={
                  String(
                    p.vatRegistered ?? ""
                  )
                }

                onChange={e =>
                  set({
                    ...p,

                    vatRegistered:
                      e.target.value === "true",

                    vatNumber:
                      ""
                  })
                }
              >
                <option value="" disabled>
                  Select your status
                </option>

                <option value="false">
                  No
                </option>

                <option value="true">
                  Yes
                </option>
              </select>
            </label>

            {p.vatRegistered && (
              <label className="block">
                South African VAT number

                <input
                  className={field}

                  required

                  inputMode="numeric"

                  pattern="4[0-9]{9}"

                  maxLength={10}

                  value={p.vatNumber}

                  onChange={e =>
                    set({
                      ...p,

                      vatNumber:
                        e.target.value
                    })
                  }
                />
              </label>
            )}

            <button className={button}>
              Save billing details
            </button>
          </fieldset>
        </form>
      )}

      <p role="status">
        {busy
          ? "Please wait…"
          : notice}
      </p>
    </div>
  );
}

/* ==========================================
   WEBSITE SUBSCRIPTION MANAGEMENT
   ========================================== */

function Renewals({
  user
}: {
  user: User;
}) {
  const [
    plans,
    set
  ] = useState<Plan[]>([]);

  const [more, show] = useState(false);

  const [busy, lock] = useState(false);

  const [notice, say] = useState("");

  const [sent, mark] = useState("");

  const [code, enter] = useState("");

  const active = useRef(false);

  /* ========================================
     LOAD SUBSCRIPTIONS AND PROCESS PAYMENTS
     ======================================== */

  async function run(
    action:
      | "list"
      | "more"
      | "send"
      | "start"
      | "verify",

    p?: Plan,

    returned?: string
  ) {
    if (active.current) return;

    active.current = true;

    lock(true);
    say("");

    try {
      const invoice =
        p?.invoice || returned;

      if (invoice) {
        const result = await api(
          user,

          "website-renewals",

          {
            action,

            invoice,

            amount:
              p?.monthly,

            confirm:
              action !== "verify",

            code:
              action === "start"
                ? code
                : undefined
          }
        );

        /* Verification email sent. */

        if (result.sent === true) {
          mark(invoice);

          enter("");

          say(
            "Check your email. The latest code expires in ten minutes."
          );

          return;
        }

        /* ==================================
           VERIFIED PAYSTACK CHECKOUT
           ================================== */

        if (
          action === "start" &&

          typeof result.url === "string"
        ) {
          const url = new URL(
            result.url
          );

          if (
            url.origin !==
              "https://checkout.paystack.com" ||

            url.username ||

            url.password ||

            url.pathname === "/"
          ) {
            throw Error(
              "Invalid checkout destination."
            );
          }

          window.location.assign(
            url.href
          );

          return;
        }

        /* ==================================
           PAYMENT CONFIRMATION
           ================================== */

        if (!result.paid) {
          throw Error(
            "Check payment status before retrying."
          );
        }

        say(
          "Payment verified for " +
          invoice.slice(-7) +
          "."
        );
      }

      /* ====================================
         LOAD OR REFRESH CUSTOMER SUBSCRIPTIONS
         ==================================== */

      const suffix =
        action === "more"

          ? "?after=" +
            plans[plans.length - 1].id

          : "";

      const data = await api(
        user,

        "website-renewals" + suffix
      );

      set(
        action === "more"
          ? [
              ...plans,
              ...data.plans
            ]

          : data.plans
      );

      show(data.more);

      mark("");

      enter("");

      if (
        !data.plans.length &&
        !invoice
      ) {
        say(
          "No further subscriptions found."
        );
      }
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Check payment status before retrying."
      );
    } finally {
      active.current = false;

      lock(false);
    }
  }

  /* ========================================
     AUTOMATIC PAYSTACK RETURN VERIFICATION
     ======================================== */

  useEffect(() => {
    const invoice =
      new URLSearchParams(
        window.location.search
      ).get("renewal");

    if (
      invoice &&

      /^[a-f0-9]{64}-\d{4}-\d{2}$/
        .test(invoice)
    ) {
      void run(
        "verify",
        undefined,
        invoice
      );
    }
  }, [user]);

  /* ========================================
     SUBSCRIPTION DASHBOARD
     ======================================== */

  return (
    <fieldset
      disabled={busy}

      className={panel}
    >
      <legend className="px-2 text-lg font-semibold">
        Website subscriptions
      </legend>

      <button
        type="button"

        className="text-cyan-200 underline"

        onClick={() =>
          run("list")
        }
      >
        View or refresh subscriptions
      </button>

      <p role="status">
        {busy
          ? "Checking billing…"
          : notice}
      </p>

      {plans.map(
        p => (
          <article
            key={p.id}

            className="space-y-3 border-t border-slate-700 pt-4"
          >
            <h3 className="break-all font-semibold">
              {p.host || p.project}
            </h3>

            <p>
              {money(p.monthly)} monthly
              {" · "}
              {p.state}

              {p.suspended
                ? " · Billing suspended"
                : ""}
            </p>

            {p.domain !== "unmanaged" && (
              <p>
                Domain status · {p.domain}
              </p>
            )}

            {/* OUTSTANDING MONTHLY INVOICE */}

            {p.invoice && (
              <>
                <p>
                  Hosting for{" "}
                  {p.invoice.slice(-7)}

                  {" · "}

                  {money(p.monthly)}

                  {" · Due by end of "}

                  {new Date(
                    p.start + 7200000 - 1
                  )
                    .toISOString()
                    .slice(0, 10)}

                  {" SAST"}
                </p>

                {p.enabled &&
                p.state !== "review" ? (
                  <>
                    <button
                      type="button"

                      className={button}

                      onClick={() =>
                        run("send", p)
                      }
                    >
                      {sent === p.invoice
                        ? "Resend code"
                        : "Email payment code"}
                    </button>

                    {/* PURCHASE VERIFICATION */}

                    {sent === p.invoice && (
                      <form
                        className="max-w-sm space-y-2"

                        onSubmit={e => {
                          e.preventDefault();

                          void run(
                            "start",
                            p
                          );
                        }}
                      >
                        <label>
                          Six-digit email code

                          <input
                            className={field}

                            required

                            inputMode="numeric"

                            autoComplete="one-time-code"

                            pattern="[0-9]{6}"

                            maxLength={6}

                            value={code}

                            onChange={e =>
                              enter(
                                e.target.value
                                  .replace(/\D/g, "")
                              )
                            }
                          />
                        </label>

                        <button
                          className={button}

                          disabled={
                            code.length !== 6
                          }
                        >
                          Pay {money(p.monthly)} with Paystack
                        </button>
                      </form>
                    )}
                  </>
                ) : (
                  <p>
                    Checkout paused. Contact
                    support about this invoice.
                  </p>
                )}

                {/* PAYMENT STATUS RECOVERY */}

                <button
                  type="button"

                  className="block text-cyan-200 underline"

                  onClick={() =>
                    run("verify", p)
                  }
                >
                  Check payment status
                </button>
              </>
            )}
          </article>
        )
      )}

      {/* ADDITIONAL CUSTOMER SUBSCRIPTIONS */}

      {more && (
        <button
          type="button"

          className={button}

          onClick={() =>
            run("more")
          }
        >
          More websites
        </button>
      )}
    </fieldset>
  );
}
