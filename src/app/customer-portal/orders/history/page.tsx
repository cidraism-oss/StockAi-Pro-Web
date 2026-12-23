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
   CUSTOMER WEBSITE ORDER DASHBOARD
   ========================================== */

type Project = {
  id: string;
  title: string;
  test: boolean;
};

type Row = {
  id: string;
  date: number;
  customer: string;
  total: number;
  currency: string;
  status: string;
};

type Detail = {
  id: string;
  name: string;
  email: string;
  payment: string;
  status: string;
  allowed: string[];

  lines: {
    id: string;
    product: string;
    name: string;
    quantity: number;
    unit: number;
  }[];
};

/* ==========================================
   CURRENCY FORMATTING
   ========================================== */

function money(
  n: number,
  currency: string
) {
  const f = new Intl.NumberFormat(
    "en-ZA",
    {
      style: "currency",

      currency,

      currencyDisplay: "code"
    }
  );

  return f.format(
    n /
    10 ** (
      f.resolvedOptions()
        .maximumFractionDigits ?? 2
    )
  );
}

/* ==========================================
   AUTHENTICATED API REQUEST
   ========================================== */

async function request(
  user: User,
  body?: object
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
    body
      ? "/api/portal/orders/history"
      : "/api/portal",

    {
      method: body ? "POST" : "GET",

      cache: "no-store",

      headers: {
        Authorization:
          "Bearer " + token,

        "Content-Type":
          "application/json"
      },

      body: body
        ? JSON.stringify(body)
        : undefined
    }
  );

  const data = await res.json();

  if (!res.ok) {
    throw Error(
      data.message ||
      "Unable to load orders."
    );
  }

  return data;
}

/* ==========================================
   CUSTOMER AUTHENTICATION
   ========================================== */

export default function History() {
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
  ) : (
    <p className="p-6 text-slate-300">
      Sign in to manage orders.
    </p>
  );
}

/* ==========================================
   ORDER MANAGEMENT PANEL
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

  const [rows, show] =
    useState<Row[]>([]);

  const [after, page] =
    useState("");

  const [detail, open] =
    useState<Detail>();

  const [message, say] =
    useState("");

  const [busy, lock] =
    useState(false);

  /* ========================================
     LOAD CUSTOMER WEBSITE PROJECTS
     ======================================== */

  useEffect(() => {
    request(user)
      .then(d =>
        list(
          d.projects.filter(
            (p: Project) => !p.test
          )
        )
      )
      .catch(e =>
        say(e.message)
      );
  }, [user]);

  /* ========================================
     LOAD AND MANAGE ORDERS
     ======================================== */

  async function run(
    site: string,

    cursor = "",

    id = "",

    next = ""
  ) {
    if (busy) {
      return;
    }

    if (
      next &&
      !window.confirm(
        "Mark order " +
        id +
        " as " +
        next +
        "? This does not charge or refund the buyer."
      )
    ) {
      return;
    }

    choose(site);

    say("");

    if (!id) {
      open(undefined);

      show([]);

      page("");
    }

    if (!site) {
      return;
    }

    lock(true);

    try {

      /* LOAD ORDER HISTORY */

      if (!id) {
        const data = await request(
          user,

          {
            project: site,

            action: "list",

            after: cursor
          }
        );

        show(data.rows);

        page(data.after);

        if (!data.rows.length) {
          say("No orders found.");
        }

      } else if (next) {

        /* UPDATE ORDER STATUS */

        const data = await request(
          user,

          {
            project: site,

            action: "update",

            id,

            expected:
              detail?.status,

            next
          }
        );

        show(
          rows.map(r =>
            r.id === id
              ? {
                  ...r,

                  status: data.status
                }
              : r
          )
        );

        open(undefined);

        say(
          "Order marked " +
          data.status +
          "."
        );

      } else {

        /* LOAD INDIVIDUAL ORDER */

        const data = await request(
          user,

          {
            project: site,

            action: "detail",

            id
          }
        );

        open({
          ...data,
          id
        });

        show(
          rows.map(r =>
            r.id === id
              ? {
                  ...r,

                  status: data.status
                }
              : r
          )
        );
      }

    } catch (e) {
      open(undefined);

      show([]);

      page("");

      say(
        e instanceof Error
          ? e.message
          : "Refresh orders."
      );

    } finally {
      lock(false);
    }
  }

  /* ========================================
     REUSABLE BUTTON STYLE
     ======================================== */

  const button = `
    rounded-lg
    bg-cyan-200
    px-4
    py-2
    font-semibold
    text-slate-950
    transition
    hover:bg-cyan-100
    disabled:opacity-50
  `;

  return (
    <fieldset
      disabled={busy}

      className="
        mx-auto
        max-w-5xl
        space-y-4
        rounded-2xl
        border
        border-slate-700
        bg-slate-950
        p-6
        text-white
      "
    >
      {/* DASHBOARD HEADER */}

      <h1
        className="
          text-2xl
          font-bold
          text-cyan-200
        "
      >
        Order history
      </h1>

      <p className="text-sm text-slate-300">
        Review incoming orders and manage
        their fulfilment status.
      </p>

      {/* WEBSITE SELECTION */}

      <select
        className="
          w-full
          rounded-lg
          border
          border-slate-600
          bg-slate-800
          p-3
        "

        aria-label="Website"

        value={project}

        onChange={e =>
          run(e.target.value)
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

      {/* REFRESH ORDER HISTORY */}

      {project && (
        <button
          type="button"

          className={button}

          onClick={() =>
            run(project)
          }
        >
          Refresh newest orders
        </button>
      )}

      {/* STATUS NOTIFICATIONS */}

      <p
        role="status"

        className="text-cyan-200"
      >
        {busy
          ? "Working…"
          : message}
      </p>

      {/* ====================================
          ORDER HISTORY RECORDS
          ==================================== */}

      {rows.map(r => (
        <article
          key={r.id}

          className="
            space-y-3
            rounded-xl
            border
            border-slate-700
            bg-slate-900
            p-4
          "
        >
          {/* ORDER SUMMARY */}

          <h2
            className="
              font-semibold
              text-cyan-200
            "
          >
            {new Date(
              r.date
            ).toLocaleString("en-ZA")}

            {" · "}

            {money(
              r.total,
              r.currency
            )}

            {" · "}

            {r.status}
          </h2>

          <p className="break-all">
            Order {r.id}
          </p>

          <p
            className="
              break-all
              text-slate-300
            "
          >
            Customer {r.customer}
          </p>

          {/* OPEN ORDER DETAILS */}

          {detail?.id !== r.id ? (
            <button
              type="button"

              className={button}

              onClick={() =>
                run(
                  project,
                  "",
                  r.id
                )
              }
            >
              View order
            </button>
          ) : (
            <div
              className="
                space-y-3
                rounded-lg
                bg-slate-950
                p-4
              "
            >
              <button
                type="button"

                className="
                  text-cyan-200
                  underline
                "

                onClick={() =>
                  open(undefined)
                }
              >
                Close details
              </button>

              {/* CUSTOMER CONTACT DETAILS */}

              {detail.email && (
                <p className="break-all">
                  {detail.name}

                  {" · "}

                  {detail.email}
                </p>
              )}

              {/* PAYMENT STATUS */}

              <p
                className="
                  font-semibold
                  text-amber-200
                "
              >
                Payment {detail.payment}
              </p>

              {/* ORDER PRODUCTS */}

              <p
                className="
                  text-sm
                  text-slate-300
                "
              >
                Current product names and
                original order prices
              </p>

              {detail.lines.map(l => (
                <p
                  key={l.id}

                  className="
                    break-words
                    border-b
                    border-slate-700
                    pb-3
                  "
                >
                  {l.name}

                  {" ("}

                  {l.product}

                  {") · "}

                  {l.quantity}

                  {" × "}

                  {money(
                    l.unit,
                    r.currency
                  )}

                  {" = "}

                  {money(
                    l.quantity *
                    l.unit,

                    r.currency
                  )}
                </p>
              ))}

              {/* ORDER MANAGEMENT ACTIONS */}

              <div
                className="
                  flex
                  flex-wrap
                  gap-3
                "
              >
                {detail.allowed.map(s => (
                  <button
                    key={s}

                    type="button"

                    className={button}

                    onClick={() =>
                      run(
                        project,
                        "",
                        r.id,
                        s
                      )
                    }
                  >
                    Mark {s}
                  </button>
                ))}
              </div>

              <p
                className="
                  text-xs
                  text-slate-400
                "
              >
                Changing fulfilment status
                does not process a payment
                or refund.
              </p>
            </div>
          )}
        </article>
      ))}

      {/* LOAD OLDER ORDERS */}

      {after && (
        <button
          type="button"

          className={button}

          onClick={() =>
            run(
              project,
              after
            )
          }
        >
          Older orders
        </button>
      )}
    </fieldset>
  );
}
