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
   STOCKAI-PRO CUSTOMER ORDER MANAGEMENT
   ========================================== */

type Project = {
  id: string;
  title: string;
  test: boolean;
};

type Product = {
  id: string;
  sku: string;
  name: string;
  priceMinor: number;
  currency: string;
};

type Line = Product & {
  quantity: number;
};

/* ==========================================
   CURRENCY FORMATTING
   ========================================== */

function money(
  n: number,
  c: string
) {
  const fmt = new Intl.NumberFormat(
    "en-ZA",
    {
      style: "currency",
      currency: c,
      currencyDisplay: "code"
    }
  );

  return fmt.format(
    n /
    10 ** (
      fmt.resolvedOptions()
        .maximumFractionDigits ?? 2
    )
  );
}

/* ==========================================
   AUTHENTICATION
   ========================================== */

export default function Orders() {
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
      Sign in to record an order.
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
    useState<Product[]>([]);

  const [next, page] =
    useState("");

  const [cart, save] =
    useState<Line[]>([]);

  const [customer, setCustomer] =
    useState("");

  const [ticket, setTicket] =
    useState("");

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  /* ========================================
     AUTHENTICATED API REQUESTS
     ======================================== */

  async function request(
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
        ? "/api/portal/orders"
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
        "Request failed."
      );
    }

    return data;
  }

  /* ========================================
     LOAD CUSTOMER WEBSITE PROJECTS
     ======================================== */

  useEffect(() => {
    request()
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
     LOAD PRODUCT CATALOGUE
     ======================================== */

  async function load(
    id: string,
    after = ""
  ) {
    if (!after) {
      if (
        cart.length &&
        !confirm(
          "Discard this cart and reload?"
        )
      ) {
        return;
      }

      choose(id);

      show([]);

      save([]);

      page("");

      setTicket("");

      setCustomer("");
    }

    say("");

    if (!id) return;

    lock(true);

    try {
      const d = await request({
        action: "list",
        project: id,
        after
      });

      show(d.rows);

      page(d.next);

      if (!d.rows.length) {
        say("No products found.");
      }

    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Could not load catalogue."
      );

    } finally {
      lock(false);
    }
  }

  /* ========================================
     CALCULATE CART TOTAL
     ======================================== */

  const total = cart.reduce(
    (n, l) =>
      n + l.priceMinor * l.quantity,

    0
  );

  const currency =
    cart[0]?.currency;

  /* ========================================
     CONFIRM AND SUBMIT ORDER
     ======================================== */

  async function submit() {
    if (
      !confirm(
        "Record this order for " +
        customer +
        " at " +
        money(total, currency) +
        "? No payment will be taken."
      )
    ) {
      return;
    }

    const key =
      ticket || crypto.randomUUID();

    setTicket(key);

    lock(true);

    say("");

    try {
      const d = await request({
        action: "submit",

        project,

        ticket: key,

        confirm: true,

        customerKey: customer,

        items: cart
      });

      say(
        "Order recorded. Reference " +
        d.id
      );

      save([]);

      setCustomer("");

      setTicket("");

    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Retry the same order."
      );

    } finally {
      lock(false);
    }
  }

  /* ========================================
     CUSTOMER PORTAL INTERFACE
     ======================================== */

  return (
    <fieldset
      disabled={busy}
      className="
        mx-auto
        max-w-4xl
        space-y-5
        rounded-2xl
        border
        border-slate-700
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
        Record a customer order
      </h1>

      <p className="text-sm text-slate-300">
        This records an order only.
        No payment or stock adjustment
        is made.
      </p>

      {/* WEBSITE SELECTION */}

      <select
        aria-label="Website"
        className="
          w-full
          rounded-lg
          border
          border-slate-600
          bg-slate-800
          p-3
        "
        value={project}
        onChange={e =>
          void load(e.target.value)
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

      {project && (
        <button
          type="button"
          className="
            text-cyan-200
            underline
          "
          onClick={() =>
            load(project)
          }
        >
          Reload catalogue
        </button>
      )}

      {/* STATUS MESSAGES */}

      <p
        role="status"
        className="
          break-all
          text-cyan-200
        "
      >
        {busy ? "Working…" : message}
      </p>

      {/* AVAILABLE PRODUCTS */}

      {rows.length > 0 && (
        <h2 className="text-lg font-semibold">
          Product catalogue
        </h2>
      )}

      {rows.map(p => (
        <div
          key={p.id}
          className="
            flex
            flex-wrap
            items-center
            justify-between
            gap-3
            border-b
            border-slate-700
            py-3
          "
        >
          <span>
            {p.sku}
            {" · "}
            {p.name}
            {" · "}
            {money(
              p.priceMinor,
              p.currency
            )}
          </span>

          <button
            type="button"
            className="
              rounded-lg
              bg-cyan-300
              px-4
              py-2
              font-semibold
              text-slate-950
              disabled:opacity-40
            "
            disabled={
              !!ticket ||

              cart.length >= 25 ||

              cart.some(
                l =>
                  l.id === p.id ||

                  l.currency !== p.currency
              )
            }
            onClick={() =>
              save([
                ...cart,

                {
                  ...p,
                  quantity: 1
                }
              ])
            }
          >
            Add
          </button>
        </div>
      ))}

      {next && (
        <button
          type="button"
          className="
            text-cyan-200
            underline
          "
          onClick={() =>
            load(project, next)
          }
        >
          More products
        </button>
      )}

      {/* SHOPPING CART */}

      {!!cart.length && (
        <>
          <h2
            className="
              border-t
              border-slate-600
              pt-5
              text-xl
              font-semibold
              text-cyan-200
            "
          >
            Review order
          </h2>

          <fieldset
            disabled={!!ticket}
            className="space-y-4"
          >
            <label
              className="
                flex
                flex-col
                gap-2
              "
            >
              Customer reference

              <input
                className="
                  rounded-lg
                  border
                  border-slate-600
                  bg-slate-800
                  p-3
                "
                value={customer}
                onChange={e =>
                  setCustomer(
                    e.target.value
                  )
                }
                placeholder="e.g. CUST-001"
              />
            </label>

            {cart.map(l => (
              <div
                key={l.id}
                className="
                  flex
                  flex-wrap
                  items-center
                  justify-between
                  gap-3
                  rounded-xl
                  border
                  border-slate-700
                  bg-slate-900
                  p-4
                "
              >
                <span>
                  {l.sku}
                  {" · "}
                  {l.name}
                </span>

                <input
                  type="number"
                  min="1"
                  max="9999"
                  aria-label={
                    l.sku + " quantity"
                  }
                  className="
                    w-24
                    rounded-lg
                    border
                    border-slate-600
                    bg-slate-800
                    p-2
                  "
                  value={l.quantity || ""}
                  onChange={e =>
                    save(
                      cart.map(x =>
                        x.id === l.id
                          ? {
                              ...x,

                              quantity:
                                Number(
                                  e.target.value
                                )
                            }
                          : x
                      )
                    )
                  }
                />

                <span className="text-emerald-300">
                  {money(
                    l.quantity *
                    l.priceMinor,

                    currency
                  )}
                </span>

                <button
                  type="button"
                  className="
                    text-red-300
                    underline
                  "
                  onClick={() =>
                    save(
                      cart.filter(
                        x => x.id !== l.id
                      )
                    )
                  }
                >
                  Remove
                </button>
              </div>
            ))}
          </fieldset>

          {/* ORDER TOTAL */}

          <p
            className="
              text-right
              text-2xl
              font-bold
              text-emerald-300
            "
          >
            Total {money(total, currency)}
          </p>

          {/* ORDER CONFIRMATION */}

          <button
            type="button"
            className="
              w-full
              rounded-xl
              bg-cyan-300
              p-4
              font-bold
              text-slate-950
              disabled:opacity-40
            "
            disabled={
              !/^[a-zA-Z0-9_-]{1,128}$/.test(
                customer
              ) ||

              /^__.*__$/.test(customer) ||

              !Number.isSafeInteger(
                total
              ) ||

              cart.some(
                l =>
                  !Number.isInteger(
                    l.quantity
                  ) ||

                  l.quantity < 1 ||

                  l.quantity > 9999
              )
            }
            onClick={submit}
          >
            {ticket
              ? "Retry same order"
              : "Confirm order"}
          </button>
        </>
      )}
    </fieldset>
  );
}
