"use client";

import {
  useRef,
  useState,
  type FormEvent
} from "react";

import {
  useParams
} from "next/navigation";

/* ==========================================
   STOCKAI-PRO
   PUBLIC CATALOGUE AND CUSTOMER CHECKOUT
   ========================================== */

export type Product = {
  id: string;
  name: string;
  sku: string;
  priceMinor: number;
  currency: string;
};

/* ==========================================
   INTERNATIONAL CURRENCY FORMATTING
   ========================================== */

function money(
  amount: number,
  currency: string
) {
  const fmt = new Intl.NumberFormat(
    "en-ZA",
    {
      style: "currency",

      currency,

      currencyDisplay: "code"
    }
  );

  return fmt.format(
    amount /
    10 ** (
      fmt.resolvedOptions()
        .maximumFractionDigits ?? 2
    )
  );
}

/* ==========================================
   PUBLIC CATALOGUE
   ========================================== */

export default function Catalogue({
  title,

  products,

  cartEnabled
}: {
  title: string;

  products: Product[];

  cartEnabled: boolean;
}) {
  const {
    release
  } = useParams<{
    release: string;
  }>();

  /* ========================================
     CUSTOMER INTERFACE STATE
     ======================================== */

  const [search, setSearch] =
    useState("");

  const [cart, setCart] =
    useState(
      new Map<string, number>()
    );

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  const [receipt, show] =
    useState("");

  const [retry, setRetry] =
    useState(false);

  const sending =
    useRef(false);

  const pending =
    useRef("");

  /* ========================================
     SHOPPING CART CALCULATIONS
     ======================================== */

  const lines = products.filter(
    p => cart.has(p.id)
  );

  const currency =
    lines[0]?.currency;

  const total = lines.reduce(
    (n, p) =>
      n +
      p.priceMinor *
      cart.get(p.id)!,

    0
  );

  /* ========================================
     PRODUCT SEARCH
     ======================================== */

  const visible = products.filter(
    p =>
      (
        p.name +
        " " +
        p.sku
      )
        .toLowerCase()
        .includes(
          search
            .trim()
            .toLowerCase()
        )
  );

  /* ========================================
     UPDATE CART QUANTITIES
     ======================================== */

  function change(
    p: Product,

    qty: number
  ) {
    if (
      !cartEnabled ||

      pending.current ||

      qty < 0 ||

      qty > 9999
    ) {
      return;
    }

    const next = new Map(cart);

    if (qty) {
      next.set(
        p.id,
        qty
      );

    } else {
      next.delete(p.id);
    }

    setCart(next);

    say("");

    show("");
  }

  /* ========================================
     CUSTOMER ORDER SUBMISSION
     ======================================== */

  async function submit(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    if (
      sending.current ||

      !cartEnabled ||

      !lines.length
    ) {
      return;
    }

    const form = new FormData(
      e.currentTarget
    );

    /* PRESERVE ORIGINAL REQUEST FOR RETRIES */

    if (!pending.current) {
      pending.current = JSON.stringify({
        release,

        ticket:
          crypto.randomUUID(),

        confirm: true,

        name: String(
          form.get("name")
        ).trim(),

        email: String(
          form.get("email")
        ).trim(),

        items: lines.map(p => ({
          ...p,

          quantity:
            cart.get(p.id)
        }))
      });
    }

    sending.current = true;

    lock(true);

    say("");

    try {
      const res = await fetch(
        "/api/shop/orders",

        {
          method: "POST",

          headers: {
            "Content-Type":
              "application/json"
          },

          body: pending.current
        }
      );

      const data = await res.json();

      if (!res.ok) {
        if (
          !retry &&

          res.status >= 400 &&

          res.status < 500
        ) {
          pending.current = "";
        }

        throw Error(
          data.message ||
          "Order could not be confirmed."
        );
      }

      /* VERIFY ORDER REFERENCE */

      if (
        !/^[a-f0-9]{64}$/.test(data.id)
      ) {
        throw Error(
          "Missing order reference."
        );
      }

      /* SUCCESSFUL ORDER */

      pending.current = "";

      setRetry(false);

      show(data.id);

      setCart(new Map());

    } catch (error) {
      setRetry(
        !!pending.current
      );

      say(
        error instanceof Error
          ? error.message
          : "Unable to confirm order."
      );

    } finally {
      sending.current = false;

      lock(false);
    }
  }

  /* ========================================
     REUSABLE INTERFACE STYLES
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
    disabled:cursor-not-allowed
    disabled:opacity-50
  `;

  const input = `
    w-full
    rounded-lg
    border
    border-slate-600
    bg-slate-900
    p-3
    text-white
    placeholder:text-slate-400
    focus:border-cyan-300
  `;

  return (
    <section
      className="
        mx-auto
        max-w-6xl
        space-y-6
        px-5
        py-10
        text-white
      "
    >
      {/* WEBSITE CATALOGUE TITLE */}

      <h1
        className="
          text-3xl
          font-bold
          text-white
        "
      >
        {title}
      </h1>

      {/* PRODUCT SEARCH */}

      <input
        type="search"

        aria-label="Search catalogue"

        placeholder="Search by product or SKU"

        className={input}

        value={search}

        onChange={e =>
          setSearch(
            e.target.value
          )
        }
      />

      {/* ORDER CONFIRMATION */}

      {receipt && (
        <p
          role="status"

          className="
            break-all
            rounded-xl
            border
            border-emerald-700
            bg-emerald-950
            p-5
            text-emerald-200
          "
        >
          Order request received.
          No payment taken.

          <br />

          Save your reference

          <br />

          <strong>
            {receipt}
          </strong>
        </p>
      )}

      {/* ====================================
          OPTIONAL SHOPPING CART
          ==================================== */}

      {cartEnabled && (
        <section
          className="
            space-y-4
            rounded-xl
            border
            border-cyan-900
            bg-slate-950
            p-5
          "
        >
          <h2
            className="
              text-xl
              font-semibold
              text-cyan-200
            "
          >
            Shopping cart
          </h2>

          {!lines.length && (
            <p className="text-slate-300">
              Your cart is empty.
            </p>
          )}

          {/* CART PRODUCT ROWS */}

          <fieldset
            disabled={busy || retry}

            className="space-y-3"
          >
            {lines.map(p => {
              const qty =
                cart.get(p.id)!;

              return (
                <div
                  key={p.id}

                  className="
                    flex
                    flex-wrap
                    items-center
                    gap-3
                    border-b
                    border-slate-700
                    pb-3
                  "
                >
                  <span
                    className="
                      flex-1
                      break-words
                    "
                  >
                    {p.name}
                    {" · "}
                    {p.sku}
                  </span>

                  {/* REDUCE QUANTITY */}

                  <button
                    type="button"

                    className={button}

                    aria-label={
                      "Decrease " +
                      p.sku
                    }

                    disabled={
                      qty === 1
                    }

                    onClick={() =>
                      change(
                        p,
                        qty - 1
                      )
                    }
                  >
                    −
                  </button>

                  {/* CURRENT QUANTITY */}

                  <span
                    className="
                      min-w-8
                      text-center
                      font-semibold
                    "
                  >
                    {qty}
                  </span>

                  {/* INCREASE QUANTITY */}

                  <button
                    type="button"

                    className={button}

                    aria-label={
                      "Increase " +
                      p.sku
                    }

                    disabled={
                      qty >= 9999 ||

                      !Number.isSafeInteger(
                        total +
                        p.priceMinor
                      )
                    }

                    onClick={() =>
                      change(
                        p,
                        qty + 1
                      )
                    }
                  >
                    +
                  </button>

                  {/* PRODUCT TOTAL */}

                  <span
                    className="
                      font-semibold
                      text-emerald-300
                    "
                  >
                    {money(
                      p.priceMinor * qty,

                      p.currency
                    )}
                  </span>

                  {/* REMOVE PRODUCT */}

                  <button
                    type="button"

                    className="
                      text-cyan-200
                      underline
                    "

                    onClick={() =>
                      change(p, 0)
                    }
                  >
                    Remove
                  </button>
                </div>
              );
            })}
          </fieldset>

          {/* ==================================
              CUSTOMER CHECKOUT
              ================================== */}

          {!!lines.length && (
            <form
              className="space-y-4"

              onSubmit={submit}
            >
              {/* ORDER SUBTOTAL */}

              <p
                aria-live="polite"

                className="
                  text-right
                  text-xl
                  font-bold
                  text-emerald-300
                "
              >
                Subtotal{" "}

                {money(
                  total,
                  currency
                )}
              </p>

              <p
                className="
                  text-sm
                  text-slate-300
                "
              >
                One currency per cart.
                Up to 25 different products.
              </p>

              <h2
                className="
                  border-t
                  border-slate-700
                  pt-5
                  text-xl
                  font-semibold
                  text-cyan-200
                "
              >
                Checkout
              </h2>

              {/* CUSTOMER DETAILS */}

              <fieldset
                disabled={busy || retry}

                className="
                  grid
                  gap-4
                  sm:grid-cols-2
                "
              >
                <label
                  className="
                    flex
                    flex-col
                    gap-2
                  "
                >
                  Full name

                  <input
                    className={input}

                    name="name"

                    autoComplete="name"

                    required

                    maxLength={100}
                  />
                </label>

                <label
                  className="
                    flex
                    flex-col
                    gap-2
                  "
                >
                  Email

                  <input
                    className={input}

                    name="email"

                    autoComplete="email"

                    type="email"

                    required

                    maxLength={254}
                  />
                </label>
              </fieldset>

              <p
                className="
                  text-sm
                  text-slate-300
                "
              >
                The seller can contact you
                by email to confirm availability
                and delivery. No payment is taken.
              </p>

              {/* ERROR NOTIFICATIONS */}

              {message && (
                <p
                  role="alert"

                  className="
                    rounded-lg
                    border
                    border-amber-800
                    bg-amber-950
                    p-3
                    text-amber-200
                  "
                >
                  {message}
                </p>
              )}

              {/* RETRY NOTIFICATION */}

              {retry && (
                <p
                  className="
                    text-sm
                    text-slate-300
                  "
                >
                  Keep this page open and
                  retry the same request to
                  avoid a duplicate.
                </p>
              )}

              {/* CONFIRM ORDER */}

              <button
                type="submit"

                disabled={busy}

                className={button}
              >
                {busy
                  ? "Submitting…"
                  : retry
                    ? "Retry same request"
                    : "Confirm order request"}
              </button>
            </form>
          )}
        </section>
      )}

      {/* ====================================
          EMPTY SEARCH RESULTS
          ==================================== */}

      {!visible.length && (
        <p className="text-slate-300">
          {products.length
            ? "No matching products."
            : "No products available."}
        </p>
      )}

      {/* ====================================
          RESPONSIVE PRODUCT CATALOGUE
          ==================================== */}

      <div
        className="
          grid
          gap-4
          sm:grid-cols-2
          lg:grid-cols-3
        "
      >
        {visible.map(p => (
          <article
            key={p.id}

            className="
              space-y-3
              rounded-xl
              border
              border-slate-700
              bg-slate-900
              p-5
              transition
              hover:border-cyan-600
            "
          >
            {/* PRODUCT SKU */}

            <p
              className="
                text-sm
                text-slate-300
              "
            >
              {p.sku}
            </p>

            {/* PRODUCT NAME */}

            <h2
              className="
                break-words
                text-lg
                font-semibold
              "
            >
              {p.name}
            </h2>

            {/* PRODUCT PRICE */}

            <p
              className="
                text-lg
                font-semibold
                text-cyan-200
              "
            >
              {money(
                p.priceMinor,

                p.currency
              )}
            </p>

            {/* OPTIONAL ADD TO CART */}

            {cartEnabled && (
              <button
                type="button"

                className={button}

                disabled={
                  busy ||

                  retry ||

                  cart.has(p.id) ||

                  lines.length >= 25 ||

                  (
                    !!currency &&
                    currency !== p.currency
                  ) ||

                  !Number.isSafeInteger(
                    total +
                    p.priceMinor
                  )
                }

                onClick={() =>
                  change(p, 1)
                }
              >
                {cart.has(p.id)
                  ? "In cart"
                  : "Add to cart"}
              </button>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
