"use client";

import {
  useRef,
  useState,
  type FormEvent
} from "react";

import {
  useParams
} from "next/navigation";

export type Product = {
  imageId?: string;
  id: string;
  name: string;
  sku: string;
  priceMinor: number;
  currency: string;
};

const button =
  "rounded-lg bg-cyan-200 px-4 py-2 font-semibold text-slate-950 hover:bg-cyan-100 disabled:opacity-50";

const input =
  "w-full rounded-lg border border-slate-600 bg-slate-900 p-3 text-white focus:border-cyan-300";

function money(
  n: number,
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
    n /
    10 ** (
      fmt.resolvedOptions()
        .maximumFractionDigits ?? 2
    )
  );
}

async function direct(body: object) {
  const res = await fetch(
    "/api/shop/direct",
    {
      method: "POST",

      headers: {
        "Content-Type":
          "application/json"
      },

      cache: "no-store",

      body: JSON.stringify(body)
    }
  );

  const data = await res.json();

  if (!res.ok) {
    throw Error(
      data.message ||
      "Contact the seller before retrying."
    );
  }

  return data;
}

export default function Catalogue({
  title,
  products,
  cartEnabled,
  shipping
}: {
  shipping: ReturnType<
    typeof import("@/lib/fulfilment").options
  >;

  title: string;
  products: Product[];
  cartEnabled: boolean;
}) {
  const { release } = useParams<{
    release: string;
  }>();

  const [search, filter] =
    useState("");

  const [cart, update] =
    useState(new Map<string, number>());

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  const [receipt, show] =
    useState("");

  const [ticket, offer] =
    useState("");

  const [retry, freeze] =
    useState(false);

  const sending = useRef(false);

  const pending = useRef("");

  const lines = products.filter(
    (p) => cart.has(p.id)
  );

  const currency = lines[0]?.currency;

  const total = lines.reduce(
    (n, p) =>
      n +
      p.priceMinor * cart.get(p.id)!,

    0
  );

  const [index, pick] =
    useState(-1);

  const rates =
    currency === "ZAR" &&

    lines.every(
      (l) =>
        shipping.eligible.includes(l.sku)
    )
      ? shipping.rates
      : [];

  const rate = rates[index];

  const visible = products.filter(
    (p) =>
      (
        p.name +
        " " +
        p.sku
      )
        .toLowerCase()
        .includes(
          search.trim().toLowerCase()
        )
  );

  function change(
    p: Product,
    qty: number
  ) {
    if (
      !cartEnabled ||

      sending.current ||

      pending.current ||

      qty < 0 ||

      qty > 9999
    ) {
      return;
    }

    pick(-1);

    const next = new Map(cart);

    if (qty) {
      next.set(p.id, qty);
    } else {
      next.delete(p.id);
    }

    update(next);

    say("");

    show("");

    offer("");
  }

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

    sending.current = true;

    lock(true);

    say("");

    try {
      if (!pending.current) {
        pending.current = JSON.stringify({
          release,

          ticket:
            crypto.randomUUID(),

          confirm: true,

          name:
            String(
              form.get("name")
            ).trim(),

          email:
            String(
              form.get("email")
            ).trim(),

          choice: rate
            ? {
                index,

                version:
                  shipping.version,

                minor:
                  rate.minor,

                address:
                  form.get("address"),

                phone:
                  form.get("phone")
              }
            : {
                index: -1
              },

          items: lines.map(
            (p) => ({
              ...p,

              quantity:
                cart.get(p.id)
            })
          )
        });
      }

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

      if (
        !/^[a-f0-9]{64}$/.test(data.id)
      ) {
        throw Error(
          "Missing order reference."
        );
      }

      const saved = JSON.parse(
        pending.current
      );

      pending.current = "";

      freeze(false);

      show(data.id);

      update(new Map());

      if (
        currency === "ZAR" &&
        total + (rate?.minor ?? 0) > 0
      ) {
        const result = await direct({
          action: "available",
          release
        }).catch(() => null);

        if (result?.available) {
          offer(saved.ticket);
        }
      }
    } catch (e) {
      freeze(!!pending.current);

      say(
        e instanceof Error
          ? e.message
          : "Unable to confirm order."
      );
    } finally {
      sending.current = false;

      lock(false);
    }
  }

  async function pay() {
    if (!ticket || sending.current) {
      return;
    }

    sending.current = true;

    lock(true);

    try {
      const data = await direct({
        action: "pay",
        release,
        ticket
      });

      if (data.paid) {
        offer("");

        say("Payment verified.");

        return;
      }

      if (
        typeof data.url !== "string" ||

        !/^https:\/\/checkout\.paystack\.com\/[A-Za-z0-9_-]+$/.test(
          data.url
        )
      ) {
        throw Error(
          "Payment unavailable. Your order request remains saved."
        );
      }

      window.location.assign(data.url);
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Check with the seller before retrying."
      );
    } finally {
      sending.current = false;

      lock(false);
    }
  }

  return (
    <section className="mx-auto max-w-6xl space-y-6 px-5 py-10 text-white">
      <h1 className="text-3xl font-bold">
        {title}
      </h1>

      <input
        className={input}
        type="search"
        aria-label="Search catalogue"
        placeholder="Search by product or SKU"
        value={search}
        onChange={(e) =>
          filter(e.target.value)
        }
      />

      {receipt && (
        <div className="space-y-3 break-all rounded-xl border border-emerald-700 bg-emerald-950 p-5">
          <p>
            Order received. Save your reference
            before leaving this page.
          </p>

          <strong>
            {receipt}
          </strong>

          {ticket && cartEnabled && (
            <div>
              <button
                className={button}
                disabled={busy}
                onClick={pay}
              >
                Continue to Paystack
              </button>

              <p>
                Check the amount on Paystack
                before paying. Your selected
                fulfilment option is included.
              </p>
            </div>
          )}
        </div>
      )}

      <p
        role="status"
        className="text-amber-200"
      >
        {message}
      </p>

      {cartEnabled && (
        <section className="space-y-4 rounded-xl border border-cyan-900 bg-slate-950 p-5">
          <h2 className="text-xl font-semibold text-cyan-200">
            Shopping cart
          </h2>

          {!lines.length && (
            <p>
              Your cart is empty.
            </p>
          )}

          <fieldset
            disabled={busy || retry}
            className="space-y-3"
          >
            {lines.map((p) => {
              const q = cart.get(p.id)!;

              return (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center gap-3 border-b border-slate-700 pb-3"
                >
                  <span>
                    {p.name} · {p.sku}
                  </span>

                  <button
                    className={button}
                    aria-label={
                      "Decrease " + p.sku
                    }
                    disabled={q === 1}
                    onClick={() =>
                      change(p, q - 1)
                    }
                  >
                    −
                  </button>

                  <span>{q}</span>

                  <button
                    className={button}
                    aria-label={
                      "Increase " + p.sku
                    }
                    disabled={
                      q >= 9999 ||
                      !Number.isSafeInteger(
                        total + p.priceMinor
                      )
                    }
                    onClick={() =>
                      change(p, q + 1)
                    }
                  >
                    +
                  </button>

                  <span>
                    {money(
                      p.priceMinor * q,
                      p.currency
                    )}
                  </span>

                  <button
                    className="text-cyan-200 underline"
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

          {!!lines.length && (
            <form
              onSubmit={submit}
              className="space-y-4"
            >
              <p
                aria-live="polite"
                className="text-right text-xl font-bold"
              >
                Subtotal {money(total, currency)}
              </p>

              <p>
                One currency per cart.
                Up to 25 different products.
              </p>

              <h2 className="text-xl font-semibold">
                Checkout
              </h2>

              <fieldset
                disabled={busy || retry}
                className="grid gap-4 sm:grid-cols-2"
              >
                <label>
                  Full name

                  <input
                    className={input}
                    name="name"
                    autoComplete="name"
                    required
                    maxLength={100}
                  />
                </label>

                <label>
                  Email

                  <input
                    className={input}
                    name="email"
                    type="email"
                    autoComplete="email"
                    required
                    maxLength={254}
                  />
                </label>

                <label>
                  Receive your order

                  <select
                    className={input}
                    value={rate ? index : -1}
                    onChange={(e) =>
                      pick(
                        Number(e.target.value)
                      )
                    }
                  >
                    <option value={-1}>
                      Free collection
                    </option>

                    {rates.map((r, i) => (
                      <option
                        value={i}
                        key={i}
                      >
                        {r.label}
                        {" · "}
                        {money(
                          r.minor,
                          currency
                        )}
                      </option>
                    ))}
                  </select>
                </label>

                {rate && (
                  <>
                    <label>
                      Phone

                      <input
                        className={input}
                        name="phone"
                        required
                        type="tel"
                        maxLength={30}
                      />
                    </label>

                    <label>
                      Full delivery address
                      including suburb, town
                      and postal code

                      <input
                        className={input}
                        name="address"
                        required
                        maxLength={400}
                      />
                    </label>

                    <p>
                      Your address and phone
                      will be shared with the
                      courier after payment.
                    </p>
                  </>
                )}

                <p>
                  Delivery{" "}
                  {money(
                    rate?.minor ?? 0,
                    currency
                  )}

                  {" · "}

                  Total{" "}
                  {money(
                    total + (rate?.minor ?? 0),
                    currency
                  )}
                </p>
              </fieldset>

              <p>
                The seller may email you to confirm
                availability and delivery. Submitting
                a request takes no payment.
              </p>

              {retry && (
                <p>
                  Retry this same request to avoid
                  a duplicate order.
                </p>
              )}

              <button
                disabled={busy}
                className={button}
              >
                {busy
                  ? "Saving…"
                  : retry
                    ? "Retry same order"
                    : "Confirm order request"}
              </button>
            </form>
          )}
        </section>
      )}

      {!visible.length && (
        <p>
          No matching products.
        </p>
      )}

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((p) => (
          <article
            key={p.id}
            className="space-y-3 rounded-xl border border-slate-700 bg-slate-900 p-5 hover:border-cyan-600"
          >
            {p.imageId && (
              <img
                loading="lazy"
                className="aspect-square w-full rounded-lg object-contain"
                alt={p.name}
                src={
                  "/api/shop/images/" +
                  release +
                  "/" +
                  p.id +
                  "?v=" +
                  p.imageId
                }
              />
            )}

            <p>{p.sku}</p>

            <h2 className="text-xl font-semibold">
              {p.name}
            </h2>

            <p>
              {money(
                p.priceMinor,
                p.currency
              )}
            </p>

            {cartEnabled && (
              <button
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
                    total + p.priceMinor
                  )
                }
                onClick={() => change(p, 1)}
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
