"use client";

import {
  useState
} from "react";

/* ==========================================
   STOCKAI-PRO
   PUBLIC PRODUCT CATALOGUE AND CART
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
  const format = new Intl.NumberFormat(
    "en-ZA",
    {
      style: "currency",

      currency,

      currencyDisplay: "code"
    }
  );

  const digits =
    format.resolvedOptions()
      .maximumFractionDigits ?? 2;

  return format.format(
    amount / 10 ** digits
  );
}

/* ==========================================
   PRODUCT CATALOGUE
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
  /* ========================================
     PRODUCT SEARCH
     ======================================== */

  const [search, setSearch] =
    useState("");

  /* ========================================
     CUSTOMER SHOPPING CART
     ======================================== */

  const [cart, setCart] =
    useState(
      new Map<string, number>()
    );

  const query = search
    .trim()
    .toLowerCase();

  const visible = products.filter(
    p =>
      (
        p.name +
        " " +
        p.sku
      )
        .toLowerCase()
        .includes(query)
  );

  /* ========================================
     CART ITEMS
     ======================================== */

  const lines = products.filter(
    p => cart.has(p.id)
  );

  const currency =
    lines[0]?.currency;

  /* ========================================
     CALCULATE CART SUBTOTAL
     ======================================== */

  const total = lines.reduce(
    (sum, p) =>
      sum +
      p.priceMinor *
      cart.get(p.id)!,

    0
  );

  /* ========================================
     UPDATE PRODUCT QUANTITIES
     ======================================== */

  function change(
    p: Product,

    quantity: number
  ) {
    if (
      !cartEnabled ||

      quantity < 0 ||

      quantity > 9999
    ) {
      return;
    }

    const next = new Map(cart);

    if (!quantity) {
      next.delete(p.id);

    } else {
      next.set(
        p.id,
        quantity
      );
    }

    setCart(next);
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
    disabled:cursor-not-allowed
    disabled:opacity-50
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

        className="
          w-full
          rounded-lg
          border
          border-slate-600
          bg-slate-900
          p-3
          text-white
          placeholder:text-slate-400
          focus:border-cyan-300
        "

        value={search}

        onChange={e =>
          setSearch(
            e.target.value
          )
        }
      />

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

                {/* PRODUCT LINE TOTAL */}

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

          {/* CART SUBTOTAL */}

          {lines.length > 0 && (
            <>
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

              <p
                className="
                  text-sm
                  text-slate-300
                "
              >
                Checkout is unavailable.
                Refreshing this page clears
                the cart.
              </p>
            </>
          )}
        </section>
      )}

      {/* ====================================
          EMPTY PRODUCT SEARCH RESULTS
          ==================================== */}

      {!visible.length && (
        <p className="text-slate-300">
          {products.length
            ? "No matching products."
            : "No products available."}
        </p>
      )}

      {/* ====================================
          RESPONSIVE PRODUCT GRID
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

            {/* CONDITIONAL ADD TO CART */}

            {cartEnabled && (
              <button
                type="button"

                className={button}

                disabled={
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
