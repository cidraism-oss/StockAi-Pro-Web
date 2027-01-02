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
  websiteRequest
} from "@/lib/portalWebsiteRequest";

import {
  revisionPages
} from "@/lib/revisionPages";

import {
  controls,
  paymentLink,
  returnKey
} from "@/lib/revisionPaymentState";

/* ==========================================
   STOCKAI-PRO CUSTOMER PORTAL
   WEBSITE REVISION MANAGEMENT
   ========================================== */

export default function Revisions() {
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

  return user ? (
    <Panel
      key={user.uid}
      user={user}
    />
  ) : (
    <p>
      Sign in to manage revisions.
    </p>
  );
}

/* ==========================================
   AUTHENTICATED CUSTOMER REQUESTS
   ========================================== */

async function post(
  user: User,

  body: Record<string, unknown>,

  payment = false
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
    "/api/portal/revisions" +

    (
      payment
        ? "/payment"
        : ""
    ),

    {
      method: "POST",

      cache: "no-store",

      redirect: "error",

      signal:
        AbortSignal.timeout(25000),

      headers: {
        Authorization:
          "Bearer " + token,

        "Content-Type":
          "application/json"
      },

      body:
        JSON.stringify(body)
    }
  );

  const d = await res.json();

  if (
    clientAuth()?.currentUser !== user
  ) {
    throw Error(
      "Sign in again."
    );
  }

  if (!res.ok) {
    throw Error(
      d.message ||
      "Check request status."
    );
  }

  return d;
}

/* ==========================================
   CUSTOMER PROJECT TYPE
   ========================================== */

type Project = {
  id: string;

  title: string;

  test: boolean;

  status: string;
};

/* ==========================================
   REVISION MANAGEMENT PANEL
   ========================================== */

function Panel({
  user
}: {
  user: User;
}) {
  const [
    items,
    list
  ] = useState<Project[]>([]);

  const [
    project,
    pick
  ] = useState("");

  const [
    pages,
    write
  ] = useState("");

  const [
    note,
    edit
  ] = useState("");

  const [
    key,
    save
  ] = useState("");

  const [
    state,
    show
  ] = useState("");

  const [
    message,
    say
  ] = useState("");

  const [
    busy,
    lock
  ] = useState(false);

  const [
    amount,
    price
  ] = useState(0);

  const [
    code,
    type
  ] = useState("");

  const [
    sent,
    issued
  ] = useState(false);

  const [
    receipt,
    report
  ] = useState("");

  const flags =
    controls(state);

  /* ========================================
     AUTOMATIC PAYSTACK RETURN VERIFICATION
     ======================================== */

  useEffect(() => {
    const k = returnKey(
      location.search
    );

    if (!k) {
      return;
    }

    let active = true;

    report(
      "Verifying returned payment…"
    );

    post(
      user,

      {
        action: "verify",

        key: k
      },

      true
    )
      .then(d => {
        if (active) {
          report(
            d.paid === true

              ? "Returned payment verified. Refresh your request."

              : "Payment unconfirmed."
          );
        }
      })
      .catch(() => {
        if (active) {
          report(
            "Payment unconfirmed. Check status before paying again."
          );
        }
      });

    return () => {
      active = false;
    };
  }, [user]);

  /* ========================================
     RESET CUSTOMER SELECTION
     ======================================== */

  function reset(
    id: string
  ) {
    pick(id);

    show("");

    save("");

    write("");

    edit("");

    say("");

    price(0);

    issued(false);

    type("");
  }

  /* ========================================
     PROCESS CUSTOMER ACTIONS
     ======================================== */

  async function run(
    action: string
  ) {
    lock(true);

    say("");

    try {
      /* ====================================
         LOAD PAID CUSTOMER PROJECTS
         ==================================== */

      if (action === "load") {
        const data =
          await websiteRequest(
            user,

            ""
          );

        const rows =
          data.projects.filter(
            (p: Project) =>
              !p.test &&

              p.status === "paid" &&

              /^project-[a-f0-9]{64}$/.test(
                p.id
              )
          );

        list(rows);

        reset("");

        if (!rows.length) {
          say(
            "No paid projects found."
          );
        }

        return;
      }

      /* ====================================
         PAYMENT MANAGEMENT ACTIONS
         ==================================== */

      if (
        [
          "send",
          "start",
          "verify"
        ].includes(action)
      ) {
        const d = await post(
          user,

          {
            action,

            project,

            key,

            amount,

            confirmed:
              action === "start",

            code:
              action === "start"
                ? code
                : undefined
          },

          true
        );

        /* SEND EMAIL VERIFICATION */

        if (
          action === "send" &&
          d.sent === true
        ) {
          issued(true);

          type("");

          say(
            "Check your email for the code."
          );

          return;
        }

        /* OPEN VERIFIED PAYMENT GATEWAY */

        if (action === "start") {
          location.assign(
            paymentLink(
              d,

              key
            )
          );

          return;
        }

        /* CONFIRM PAYMENT STATUS */

        if (d.paid !== true) {
          throw Error(
            "Payment unconfirmed."
          );
        }

        show("paid");

        issued(false);

        type("");

        say(
          "Payment verified."
        );

        report("");

        return;
      }

      /* ====================================
         REVISION REQUEST MANAGEMENT
         ==================================== */

      const d = await post(
        user,

        {
          action,

          project,

          key,

          confirmed:
            action === "submit" ||
            action === "cancel",

          ...(
            [
              "quote",
              "submit"
            ].includes(action)

              ? {
                  pages:
                    revisionPages(pages),

                  note
                }

              : {}
          )
        }
      );

      issued(false);

      type("");

      show(d.state);

      save(
        d.key ?? ""
      );

      /* ====================================
         DISPLAY CURRENT REVISION DETAILS
         ==================================== */

      if (
        d.quote &&

        d.state !== "cancelled"
      ) {
        write(
          d.quote.pages.join(", ")
        );

        edit(
          d.quote.note
        );

        price(
          d.quote.totalCents
        );

        say(
          d.state === "paid"

            ? "Payment verified."

            : "Request status · " +
              d.state
        );
      } else {
        price(0);

        say(
          d.state === "cancelled"

            ? "Request cancelled."

            : "Approved pages 1–" +
              d.count
        );
      }
    } catch (e) {
      if (action === "start") {
        show("");

        issued(false);

        type("");
      }

      say(
        e instanceof Error

          ? e.message

          : "Refresh status before retrying."
      );
    } finally {
      lock(false);
    }
  }

  /* ========================================
     CUSTOMER INTERFACE
     ======================================== */

  const input =
    "block w-full rounded bg-slate-800 p-3";

  return (
    <section
      className="
        glass-panel
        mx-auto
        max-w-2xl
        space-y-4
        p-6
      "
    >
      <h1>
        Post-launch website changes
      </h1>

      <p>
        R25 per page. Confirming a request
        does not take payment.
      </p>

      <p role="status">
        {receipt}
      </p>

      <fieldset
        disabled={busy}
        className="space-y-4"
      >
        {/* CUSTOMER PROJECT SELECTION */}

        <button
          onClick={() => run("load")}
        >
          Load paid projects
        </button>

        {!!items.length && (
          <select
            aria-label="Project"
            className={input}
            value={project}
            onChange={e =>
              reset(e.target.value)
            }
          >
            <option value="">
              Choose a website
            </option>

            {items.map(p => (
              <option
                key={p.id}
                value={p.id}
              >
                {p.title}

                {" · "}

                {p.id.slice(-8)}
              </option>
            ))}
          </select>
        )}

        {/* CHECK CURRENT REQUEST */}

        {project && (
          <button
            onClick={() => run("status")}
          >
            Check current request
          </button>
        )}

        {state && (
          <>
            {/* PAGE SELECTION */}

            <label className="block">
              Page numbers, separated by commas

              <input
                className={input}
                value={pages}
                readOnly={!flags.editable}
                onChange={e => {
                  write(e.target.value);

                  show("editing");

                  price(0);

                  say("");
                }}
              />
            </label>

            {/* CUSTOMER REVISION INSTRUCTIONS */}

            <label className="block">
              Changes required. Leave out
              passwords and private data.

              <textarea
                className={input}
                maxLength={600}
                value={note}
                readOnly={!flags.editable}
                onChange={e => {
                  edit(e.target.value);

                  show("editing");

                  price(0);

                  say("");
                }}
              />
            </label>

            {/* CURRENT PRICE AND STATUS */}

            {amount > 0 && (
              <p>
                Total R
                {(amount / 100).toFixed(2)}

                {" · "}

                {state}
              </p>
            )}

            {/* REQUEST APPROVAL */}

            {flags.editable && (
              state === "quoted" ? (
                <button
                  onClick={() => run("submit")}
                >
                  Confirm request
                </button>
              ) : (
                <button
                  onClick={() => run("quote")}
                >
                  Review estimate
                </button>
              )
            )}

            {/* CANCEL UNPAID REQUEST */}

            {flags.cancel && (
              <button
                onClick={() => run("cancel")}
              >
                Cancel unpaid request
              </button>
            )}

            {/* RECOVER PREVIOUS PAYMENT */}

            {flags.verify && (
              <p>
                <button
                  onClick={() => run("verify")}
                >
                  Verify previous payment
                </button>
              </p>
            )}

            {/* PAYMENT AND VERIFICATION */}

            {flags.checkout && (
              <div className="space-y-3">
                <button
                  onClick={() => run("send")}
                >
                  Email checkout code
                </button>

                {sent && (
                  <>
                    <label className="block">
                      Six-digit code

                      <input
                        className={input}
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={code}
                        onChange={e =>
                          type(e.target.value)
                        }
                      />
                    </label>

                    <button
                      disabled={
                        !/^\d{6}$/.test(code)
                      }
                      onClick={() => run("start")}
                    >
                      Continue to Paystack · R
                      {(amount / 100).toFixed(2)}
                    </button>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </fieldset>

      {/* CUSTOMER FEEDBACK */}

      <p role="status">
        {busy
          ? "Checking…"
          : message}
      </p>
    </section>
  );
}
