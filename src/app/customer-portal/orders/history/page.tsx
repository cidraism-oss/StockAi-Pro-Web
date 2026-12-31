"use client";

import { useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { clientAuth } from "@/lib/clientAuth";

/* ==========================================
   STOCKAI-PRO
   WEBSITE ORDER AND PAYMENT DASHBOARD
   ========================================== */

type Project = {
  id: string;
  title: string;
  test: boolean;
};

type Row = {
  review: boolean;
  courier: string;
  payment: string;
  id: string;
  date: number;
  customer: string;
  total: number;
  currency: string;
  status: string;
};

type Detail = {
  review: boolean;
  reference: string;
  courier: string;
  confirmedAt: number;
  failures: string[];

  fulfilment?: {
    method: string;
    minor: number;
    address?: string;
    phone?: string;
    label?: string;
    courier?: string;
    pickup?: string;
  };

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
   INTERNATIONAL CURRENCY FORMATTING
   ========================================== */

function money(n: number, currency: string) {
  const fmt = new Intl.NumberFormat(
    "en-ZA",
    {
      style: "currency",
      currency,
      currencyDisplay: "code",
    },
  );

  return fmt.format(
    n /
      10 **
        (fmt.resolvedOptions().maximumFractionDigits ??
          2),
  );
}

/* ==========================================
   AUTHENTICATED API COMMUNICATION
   ========================================== */

async function request(
  user: User,
  body?: object,
  payment = false,
) {
  const token = await user.getIdToken();

  if (clientAuth()?.currentUser?.uid !== user.uid) {
    throw Error("Sign in again.");
  }

  const res = await fetch(
    payment
      ? "/api/shop/payment"
      : body
        ? "/api/portal/orders/history"
        : "/api/portal",
    {
      method: body ? "POST" : "GET",

      cache: "no-store",

      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },

      body: body
        ? JSON.stringify(body)
        : undefined,
    },
  );

  const data = await res.json();

  if (!res.ok) {
    throw Error(
      data.message || "Unable to load orders.",
    );
  }

  return data;
}

/* ==========================================
   CUSTOMER AUTHENTICATION
   ========================================== */

export default function History() {
  const [user, set] = useState<User | null>(null);

  useEffect(() => {
    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(auth, set);
    }
  }, []);

  return user ? (
    <Panel key={user.uid} user={user} />
  ) : (
    <p className="p-6 text-slate-300">
      Sign in to manage orders.
    </p>
  );
}

/* ==========================================
   ORDER AND PAYMENT MANAGEMENT PANEL
   ========================================== */

function Panel({ user }: { user: User }) {
  const [projects, list] = useState<Project[]>([]);

  const [project, choose] = useState("");

  const [rows, show] = useState<Row[]>([]);

  const [after, page] = useState("");

  const [detail, open] = useState<Detail>();

  const [message, say] = useState("");

  const [busy, lock] = useState(false);

  const [link, display] = useState<{
    url: string;
    reference: string;
    test: boolean;
  }>();

  /* ========================================
     LOAD CUSTOMER WEBSITE PROJECTS
     ======================================== */

  useEffect(() => {
    request(user)
      .then((d) =>
        list(
          d.projects.filter(
            (p: Project) => !p.test,
          ),
        ),
      )
      .catch((e) => say(e.message));
  }, [user]);

  /* ========================================
     ORDER AND PAYMENT ACTIONS
     ======================================== */

  async function run(
    site: string,
    cursor = "",
    id = "",
    action = "detail",
  ) {
    if (busy) {
      return;
    }

    const payment =
      action === "link" ||
      action === "verify";

    const update =
      !!id &&
      !payment &&
      action !== "detail";

    /* CONFIRM FULFILMENT CHANGES */

    if (
      update &&
      !window.confirm(
        "Mark order " +
          id +
          " as " +
          action +
          "? This does not charge, refund or disable an existing payment link.",
      )
    ) {
      return;
    }

    /* CONFIRM PAYMENT LINK REQUEST */

    if (
      action === "link" &&
      !window.confirm(
        "Confirm availability, delivery and the full order amount before preparing checkout. Continue?",
      )
    ) {
      return;
    }

    choose(site);

    say("");

    display(undefined);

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
      /* ====================================
         LOAD ORDER HISTORY
         ==================================== */

      if (!id) {
        const data = await request(
          user,
          {
            project: site,
            action: "list",
            after: cursor,
          },
        );

        show(data.rows);

        page(data.after);

        if (!data.rows.length) {
          say("No orders found.");
        }

        return;
      }

      /* ====================================
         MERCHANT PAYMENT ACTIONS
         ==================================== */

      if (payment) {
        const result = await request(
          user,
          {
            project: site,
            action,
            id,
          },
          true,
        );

        if (action === "link") {
          display(result);
        } else {
          say(result.message);
        }
      }

      /* ====================================
         LOAD OR UPDATE ORDER DETAILS
         ==================================== */

      const data = await request(
        user,
        update
          ? {
              project: site,
              action: "update",
              id,
              expected: detail?.status,
              next: action,
            }
          : {
              project: site,
              action: "detail",
              id,
            },
      );

      show((old) =>
        old.map((r) =>
          r.id === id
            ? {
                ...r,
                status: data.status,
                payment: data.payment ?? r.payment,
                courier: data.courier ?? r.courier,
                review: data.review ?? r.review,
              }
            : r,
        ),
      );

      if (update) {
        open(undefined);

        say("Order marked " + data.status + ".");
      } else {
        open({
          ...data,
          id,
        });

        if (
          data.status !== "confirmed" ||
          data.payment !== "pending"
        ) {
          display(undefined);
        }
      }
    } catch (e) {
      display(undefined);

      if (!payment) {
        open(undefined);
      }

      say(
        e instanceof Error
          ? e.message
          : "Refresh orders.",
      );
    } finally {
      lock(false);
    }
  }

  /* ========================================
     REUSABLE DASHBOARD BUTTON STYLE
     ======================================== */

  const button = `
    rounded-lg
    bg-cyan-200
    px-4
    py-2
    font-semibold
    text-slate-950
    hover:bg-cyan-100
    disabled:opacity-50
  `;

  /* ========================================
     CUSTOMER DASHBOARD
     ======================================== */

  return (
    <fieldset
      disabled={busy}
      className="
        mx-auto
        min-w-0
        max-w-4xl
        space-y-5
        bg-slate-950
        p-6
        text-white
      "
    >
      <h1
        className="
          text-2xl
          font-bold
          text-cyan-200
        "
      >
        Order history
      </h1>

      <p>
        Review incoming orders, payments and fulfilment.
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
        onChange={(e) => run(e.target.value)}
      >
        <option value="">
          Choose website
        </option>

        {projects.map((p) => (
          <option key={p.id} value={p.id}>
            {p.title}
            {" · "}
            {p.id}
          </option>
        ))}
      </select>

      {/* REFRESH ORDER HISTORY */}

      {project && (
        <button
          className={button}
          onClick={() => run(project)}
        >
          Refresh newest orders
        </button>
      )}

      {/* STATUS NOTIFICATIONS */}

      <p
        role="status"
        className="text-cyan-200"
      >
        {busy ? "Working…" : message}
      </p>

      {/* ====================================
          ORDER HISTORY RECORDS
          ==================================== */}

      {rows.map((r) => (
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
          <h2
            className="
              font-semibold
              text-cyan-200
            "
          >
            {new Date(r.date).toLocaleString("en-ZA")}

            {" · "}

            {money(r.total, r.currency)}

            {" · "}

            {r.status}

            {" · "}

            {r.payment}

            {r.review && " · Check Paystack manually"}

            {" "}

            {r.courier}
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

          {detail?.id !== r.id ? (
            <button
              className={button}
              onClick={() =>
                run(project, "", r.id)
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
                className="
                  text-cyan-200
                  underline
                "
                onClick={() => {
                  open(undefined);
                  display(undefined);
                }}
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

                {detail.reference && (
                  <span className="block break-all">
                    {detail.reference}
                  </span>
                )}

                {detail.review && (
                  <span className="block">
                    Automatic checks stopped after 24
                    hours. Check this reference in
                    Paystack and verify the payment
                    before fulfilling the order.
                  </span>
                )}

                {/* COLLECTION AND DELIVERY */}

                {detail.fulfilment && (
                  <span className="block">
                    {detail.fulfilment.method}

                    {" "}

                    {detail.fulfilment.label}

                    {" · Fee "}

                    {money(
                      detail.fulfilment.minor,
                      r.currency,
                    )}

                    {" "}

                    {detail.fulfilment.address}

                    {" "}

                    {detail.fulfilment.phone}

                    {" "}

                    {detail.fulfilment.pickup}

                    {" "}

                    {detail.fulfilment.courier}
                  </span>
                )}

                {/* COURIER CONFIRMATION */}

                {detail.courier}

                {" "}

                {detail.confirmedAt
                  ? new Date(
                      detail.confirmedAt,
                    ).toLocaleString("en-ZA")
                  : ""}

                {/* EMAIL DELIVERY FAILURES */}

                {detail.failures?.length > 0 && (
                  <span className="block">
                    Check email manually for{" "}
                    {detail.failures.join(", ")}
                  </span>
                )}
              </p>

              {detail.payment ===
                "paid_after_cancellation" && (
                <p className="text-red-300">
                  Review this payment in Paystack
                  immediately.
                </p>
              )}

              {/* ORDER PRODUCTS */}

              <p
                className="
                  text-sm
                  text-slate-300
                "
              >
                Products and original order prices
              </p>

              {detail.lines.map((l) => (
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

                  {money(l.unit, r.currency)}

                  {" = "}

                  {money(
                    l.quantity * l.unit,
                    r.currency,
                  )}
                </p>
              ))}

              {/* ORDER TOTAL */}

              <p className="font-bold text-cyan-200">
                Order total{" "}
                {money(r.total, r.currency)}
              </p>

              {/* ============================
                  ORDER MANAGEMENT ACTIONS
                  ============================ */}

              <div
                className="
                  flex
                  flex-wrap
                  gap-3
                "
              >
                {detail.allowed.map((s) => (
                  <button
                    key={s}
                    className={button}
                    onClick={() =>
                      run(project, "", r.id, s)
                    }
                  >
                    Mark {s}
                  </button>
                ))}

                {/* CREATE PAYMENT LINK */}

                {detail.email &&
                  detail.status === "confirmed" &&
                  r.currency === "ZAR" &&
                  r.total > 0 &&
                  ["pending", "unpaid"].includes(
                    detail.payment,
                  ) && (
                    <button
                      className={button}
                      onClick={() =>
                        run(
                          project,
                          "",
                          r.id,
                          "link",
                        )
                      }
                    >
                      Get Paystack link
                    </button>
                  )}

                {/* VERIFY OUTSTANDING PAYMENT */}

                {detail.payment === "pending" && (
                  <button
                    className={button}
                    onClick={() =>
                      run(
                        project,
                        "",
                        r.id,
                        "verify",
                      )
                    }
                  >
                    Verify payment
                  </button>
                )}

                {/* REFRESH ORDER DETAILS */}

                <button
                  className={button}
                  onClick={() =>
                    run(project, "", r.id)
                  }
                >
                  Refresh details
                </button>
              </div>

              {/* ============================
                  PAYMENT LINK DISPLAY
                  ============================ */}

              {link && (
                <div
                  className="
                    space-y-2
                    break-all
                  "
                >
                  <p>
                    {link.test
                      ? "TEST ONLY. Do not send to buyers."
                      : "Copy and send privately to the buyer."}
                  </p>

                  <p>{link.reference}</p>

                  <input
                    className="
                      w-full
                      bg-slate-800
                      p-3
                    "
                    aria-label="Paystack link"
                    readOnly
                    value={link.url}
                    onFocus={(e) =>
                      e.target.select()
                    }
                  />

                  <button
                    className={button}
                    onClick={async () => {
                      try {
                        await navigator.clipboard
                          .writeText(link.url);

                        say("Link copied.");
                      } catch {
                        say(
                          "Select and copy the link manually.",
                        );
                      }
                    }}
                  >
                    Copy link
                  </button>
                </div>
              )}

              {/* PAYMENT MANAGEMENT NOTICE */}

              <p
                className="
                  text-sm
                  text-slate-300
                "
              >
                Changing fulfilment does not charge,
                refund or close payment links. Check
                Paystack before shipping or cancelling.
              </p>
            </div>
          )}
        </article>
      ))}

      {/* LOAD OLDER ORDERS */}

      {after && (
        <button
          className={button}
          onClick={() => run(project, after)}
        >
          Older orders
        </button>
      )}
    </fieldset>
  );
}
