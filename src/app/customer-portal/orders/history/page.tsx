"use client";

import {
  useRef,
  useState
} from "react";

import type {
  User
} from "firebase/auth";

import {
  usePortalUser,
  useProjects,
  portal,
  button,
  input,
  money
} from "@/lib/websitePortal";

type Row = {
  id: string;
  date: number;
  customer: string;
  total: number;
  currency: string;
  status: string;
  review: boolean;
  courier: string;
  payment: string;
};

type Detail = Pick<
  Row,
  "id" | "review" | "courier" | "payment" | "status"
> & {
  stock: string;
  reference: string;
  confirmedAt: number;
  failures: string[];
  name: string;
  email: string;
  allowed: string[];

  fulfilment?: {
    method: string;
    minor: number;
    address?: string;
    phone?: string;
    label?: string;
    courier?: string;
    pickup?: string;
  };

  lines: {
    id: string;
    product: string;
    name: string;
    quantity: number;
    unit: number;
  }[];
};

type PaymentLink = {
  url: string;
  reference: string;
  test: boolean;
};

const stockLabels: Record<string, string> = {
  held: "Reserved for this order",

  sold: "Deducted from stock",

  released: "Reservation released",

  expired: "Reservation expired",

  review: "Reservation needs review",

  untracked: "Stock tracking off"
};

function warning(d: Detail) {
  if (d.payment === "paid_after_cancellation") {
    return "Payment arrived after cancellation. Check Paystack and arrange the next step with the buyer. Do not dispatch.";
  }

  if (d.payment === "paid_stock_review") {
    return "Payment received without a valid stock allocation. Check stock and Paystack before resolving with the buyer. Do not dispatch.";
  }

  if (d.stock === "review") {
    return "The reservation does not match the order. Check the order lines and inventory before proceeding.";
  }

  if (d.review) {
    return "Payment needs review. Check the reference in Paystack and use Verify payment if available.";
  }

  if (d.payment === "test_verified") {
    return "Test transaction only. No live funds received.";
  }

  if (
    ["expired", "released"].includes(d.stock) &&
    d.status !== "cancelled"
  ) {
    return "No active stock hold. Check for payment before cancelling or requesting a new order.";
  }

  return "";
}

function canLink(
  d: Detail,
  r: Row
) {
  return (
    !warning(d) &&
    !!d.email &&
    d.status === "confirmed" &&
    r.currency === "ZAR" &&
    r.total > 0 &&
    ["pending", "unpaid"].includes(d.payment) &&
    ["held", "untracked"].includes(d.stock)
  );
}

export default function History() {
  const user = usePortalUser();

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

function Panel({
  user
}: {
  user: User;
}) {
  const {
    projects,
    error
  } = useProjects(user);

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

  const [link, display] =
    useState<PaymentLink>();

  const pending = useRef(false);

  const history = "/orders/history";

  async function run(
    site: string,
    cursor = "",
    id = "",
    action = "detail"
  ) {
    if (pending.current) return;

    const payment =
      action === "link" ||
      action === "verify";

    const update =
      !!id &&
      !payment &&
      action !== "detail";

    const offline =
      action === "fulfilled" &&
      detail?.payment !== "paid";

    if (
      update &&
      !confirm(
        "Mark order " +
        id +
        " as " +
        action +
        "? " +
        (
          offline
            ? "Confirm offline payment or agreed collection terms. Held units will be deducted. "
            : ""
        ) +
        "This does not charge, refund or close payment links."
      )
    ) {
      return;
    }

    if (
      action === "link" &&
      !confirm(
        "Confirm stock, delivery and total before preparing checkout. Continue?"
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

    if (!site) return;

    pending.current = true;

    lock(true);

    try {
      if (!id) {
        const data = await portal(
          user,
          history,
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

        return;
      }

      let candidate:
        PaymentLink | undefined;

      if (payment) {
        const result =
          await portal(
            user,
            "/payment",
            {
              project: site,
              action,
              id
            }
          );

        if (action === "link") {
          candidate = result;
        } else {
          say(result.message);
        }
      }

      if (update) {
        const result = await portal(
          user,
          history,
          {
            project: site,

            action: "update",

            id,

            expected: detail?.status,

            next: action
          }
        );

        say(
          "Order marked " +
          result.status +
          "."
        );
      }

      const data: Detail = {
        ...await portal(
          user,
          history,
          {
            project: site,
            action: "detail",
            id
          }
        ),

        id
      };

      show(old =>
        old.map(r =>
          r.id === id
            ? {
                ...r,

                status: data.status,

                payment: data.payment,

                courier: data.courier,

                review: data.review
              }
            : r
        )
      );

      open(data);

      const row = rows.find(
        r => r.id === id
      );

      if (
        candidate &&
        row &&
        canLink(data, row) &&
        data.payment === "pending" &&
        candidate.reference === data.reference &&
        /^https:\/\/checkout\.paystack\.com\/[A-Za-z0-9_-]+$/.test(
          candidate.url
        )
      ) {
        display(candidate);
      }
    } catch (e) {
      open(undefined);

      display(undefined);

      say(
        (
          e instanceof Error
            ? e.message
            : "Request failed."
        ) +
        " Refresh orders before retrying."
      );
    } finally {
      pending.current = false;

      lock(false);
    }
  }

  return (
    <fieldset
      disabled={busy}
      className="mx-auto min-w-0 max-w-4xl space-y-5 bg-slate-950 p-6 text-white"
    >
      <h1 className="text-2xl font-bold text-cyan-200">
        Order history
      </h1>

      <select
        className={input}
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
          <option key={p.id} value={p.id}>
            {p.title} · {p.id}
          </option>
        ))}
      </select>

      {project && (
        <button
          className={button}
          onClick={() => run(project)}
        >
          Refresh newest orders
        </button>
      )}

      <p role="status" className="text-cyan-200">
        {busy
          ? "Working…"
          : error || message}
      </p>

      {rows.map(r => {
        const d =
          detail?.id === r.id
            ? detail
            : null;

        const act = (action: string) =>
          run(
            project,
            "",
            r.id,
            action
          );

        const f = d?.fulfilment;

        return (
          <article
            key={r.id}
            className="space-y-3 rounded-xl border border-slate-700 bg-slate-900 p-4"
          >
            <h2 className="font-semibold text-cyan-200">
              {new Date(
                r.date
              ).toLocaleString("en-ZA")}

              {" · "}

              {money(
                r.total,
                r.currency
              )}

              {" · "}

              {r.status} ·{" "}

              {r.payment.replaceAll("_", " ")}

              {r.review &&
                " · Review required"}

              {" "}

              {r.courier}
            </h2>

            <p className="break-all">
              Order {r.id}
            </p>

            <p className="break-all text-slate-300">
              Customer {r.customer}
            </p>

            {!d ? (
              <button
                className={button}
                onClick={() => act("detail")}
              >
                View order
              </button>
            ) : (
              <div className="space-y-3 rounded-lg bg-slate-950 p-4">
                <button
                  className="text-cyan-200 underline"
                  onClick={() => {
                    open(undefined);
                    display(undefined);
                  }}
                >
                  Close details
                </button>

                {d.email && (
                  <p className="break-all">
                    {d.name} · {d.email}
                  </p>
                )}

                <p className="break-all">
                  Payment ·{" "}
                  {d.payment.replaceAll("_", " ")}
                  {" "}
                  {d.reference}
                </p>

                <p>
                  Inventory ·{" "}
                  {
                    stockLabels[d.stock] ??
                    "Refresh to check stock"
                  }
                </p>

                {warning(d) && (
                  <p
                    role="alert"
                    className="rounded-lg border border-amber-700 p-3 text-amber-200"
                  >
                    {warning(d)}
                  </p>
                )}

                {f && (
                  <p>
                    {f.method} {f.label}
                    {" · Fee "}

                    {money(
                      f.minor,
                      r.currency
                    )}

                    {" "}{f.address}
                    {" "}{f.phone}
                    {" "}{f.pickup}
                    {" "}{f.courier}
                  </p>
                )}

                <p>
                  {d.courier}{" "}

                  {d.confirmedAt
                    ? new Date(
                        d.confirmedAt
                      ).toLocaleString("en-ZA")
                    : ""}
                </p>

                {!!d.failures?.length && (
                  <p>
                    Check email manually for{" "}
                    {d.failures.join(", ")}
                  </p>
                )}

                <p className="text-sm text-slate-300">
                  Products and original order prices
                </p>

                {d.lines.map(l => (
                  <p
                    key={l.id}
                    className="break-words border-b border-slate-700 pb-3"
                  >
                    {l.name} ({l.product}) ·{" "}

                    {l.quantity} ×{" "}

                    {money(
                      l.unit,
                      r.currency
                    )}

                    {" = "}

                    {money(
                      l.quantity * l.unit,
                      r.currency
                    )}
                  </p>
                ))}

                <p className="font-bold text-cyan-200">
                  Order total{" "}

                  {money(
                    r.total,
                    r.currency
                  )}
                </p>

                <div className="flex flex-wrap gap-3">
                  {d.allowed.map(s => (
                    <button
                      key={s}
                      className={button}
                      onClick={() => act(s)}
                    >
                      Mark {s}
                    </button>
                  ))}

                  {canLink(d, r) && (
                    <button
                      className={button}
                      onClick={() => act("link")}
                    >
                      Get Paystack link
                    </button>
                  )}

                  {d.payment === "pending" &&
                    d.reference && (
                      <button
                        className={button}
                        onClick={() =>
                          act("verify")
                        }
                      >
                        Verify payment
                      </button>
                    )}

                  <button
                    className={button}
                    onClick={() => act("detail")}
                  >
                    Refresh details
                  </button>
                </div>

                {link && (
                  <div className="space-y-2 break-all">
                    <p>
                      {link.test
                        ? "TEST ONLY. Do not send to buyers."
                        : "Copy and send privately to the buyer."}
                    </p>

                    <p>{link.reference}</p>

                    <input
                      className={input}
                      aria-label="Paystack link"
                      readOnly
                      value={link.url}
                      onFocus={e =>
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
                            "Select and copy the link manually."
                          );
                        }
                      }}
                    >
                      Copy link
                    </button>
                  </div>
                )}

                <p className="text-sm text-slate-300">
                  Changing fulfilment does not refund
                  or close payment links. Refresh
                  details and check Paystack before
                  shipping or cancelling.
                </p>
              </div>
            )}
          </article>
        );
      })}

      {after && (
        <button
          className={button}
          onClick={() =>
            run(project, after)
          }
        >
          Older orders
        </button>
      )}
    </fieldset>
  );
}
