"use client";

import {
  useRef,
  useState,
  type FormEvent
} from "react";

import {
  useParams
} from "next/navigation";

import type {
  availability
} from "@/lib/productInventory";

export type Product = {
  imageId?: string;
  id: string;
  name: string;
  sku: string;
  priceMinor: number;
  currency: string;

  rules:
    ReturnType<typeof availability> & {
      paused: boolean;
    };
};

const button =
  "rounded-lg bg-cyan-200 px-4 py-2 font-semibold text-slate-950 hover:bg-cyan-100 disabled:opacity-50";

const input =
  "w-full rounded-lg border border-slate-600 bg-slate-900 p-3 text-white focus:border-cyan-300";

function money(
  n: number,
  currency: string
) {
  const fmt =
    new Intl.NumberFormat(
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

async function post(
  path: string,
  body: object
) {
  const res = await fetch(
    "/api/shop/" + path,

    {
      method: "POST",

      cache: "no-store",

      headers: {
        "Content-Type":
          "application/json"
      },

      body:
        JSON.stringify(body)
    }
  );

  const data = await res.json();

  if (!res.ok) {
    throw Object.assign(
      Error(
        data.message ||
        "Request failed."
      ),

      {
        status: res.status
      }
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
    typeof import(
      "@/lib/fulfilment"
    ).options
  >;

  title: string;

  products: Product[];

  cartEnabled: boolean;
}) {
  const { release } =
    useParams<{
      release: string;
    }>();

  const [search, filter] =
    useState("");

  const [cart, update] =
    useState(
      new Map<string, number>()
    );

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  const [receipt, show] =
    useState("");

  const [ticket, offer] =
    useState("");

  const [index, pick] =
    useState(-1);

  const [pending, save] =
    useState<{
      ticket: string;
      email: string;
      body: object;
    } | null>(null);

  const [uncertain, freeze] =
    useState(false);

  const [code, enter] =
    useState("");

  const sending = useRef(false);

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

  const rates =
    currency === "ZAR" &&
    lines.every(
      l =>
        shipping.eligible.includes(l.sku)
    )
      ? shipping.rates
      : [];

  const rate = rates[index];

  const sum =
    total + (rate?.minor ?? 0);

  const visible = products.filter(
    p =>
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
    q: number
  ) {
    if (
      !cartEnabled ||
      sending.current ||
      pending
    ) {
      return;
    }

    const r = p.rules;

    if (
      q &&
      (
        q < r.minimum ||

        q > r.maxOrder ||

        (q - r.minimum) %
          r.increment ||

        !Number.isSafeInteger(
          total +
          p.priceMinor *
          (
            q -
            (cart.get(p.id) ?? 0)
          )
        )
      )
    ) {
      return;
    }

    const next = new Map(cart);

    if (q) {
      next.set(p.id, q);
    } else {
      next.delete(p.id);
    }

    update(next);

    pick(-1);

    say("");

    show("");

    offer("");
  }

  async function submit(
    e: FormEvent<HTMLFormElement>,
    resend = false
  ) {
    e.preventDefault();

    if (
      sending.current ||
      !cartEnabled ||
      !lines.length ||
      !Number.isSafeInteger(sum)
    ) {
      return;
    }

    const confirming =
      !!pending && !resend;

    sending.current = true;

    lock(true);

    say("");

    try {
      const form = new FormData(
        e.currentTarget
      );

      const key =
        pending?.ticket ??
        crypto.randomUUID();

      const email =
        pending?.email ??
        String(
          form.get("email")
        ).trim();

      const body =
        pending?.body ??
        {
          release,

          ticket: key,

          email,

          name:
            String(
              form.get("name")
            ).trim(),

          choice:
            rate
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

          items:
            lines.map(
              p => ({
                id: p.id,

                name: p.name,

                sku: p.sku,

                currency:
                  p.currency,

                priceMinor:
                  p.priceMinor,

                quantity:
                  cart.get(p.id)
              })
            )
        };

      const data = await post(
        "orders",

        {
          ...body,

          action:
            confirming
              ? "confirm"
              : "send",

          confirm:
            confirming,

          code:
            confirming
              ? code
              : undefined
        }
      );

      if (
        !confirming &&
        data.sent === true
      ) {
        save({
          ticket: key,
          email,
          body
        });

        enter("");

        say(
          "Check your email. The code expires in 10 minutes."
        );

        return;
      }

      if (
        typeof data.id !== "string" ||
        !/^[a-f0-9]{64}$/.test(data.id)
      ) {
        throw Error(
          "Missing order reference."
        );
      }

      save(null);

      freeze(false);

      enter("");

      show(data.id);

      update(new Map());

      pick(-1);

      if (
        currency === "ZAR" &&
        sum > 0
      ) {
        const result = await post(
          "direct",

          {
            action: "available",
            release
          }
        ).catch(() => null);

        if (result?.available) {
          offer(key);
        }
      }
    } catch (err) {
      const status = (
        err as {
          status?: number;
        }
      )?.status;

      if (
        confirming &&
        (
          !status ||
          status >= 500
        )
      ) {
        freeze(true);
      }

      say(
        err instanceof Error
          ? err.message
          : "Retry the same request."
      );
    } finally {
      sending.current = false;

      lock(false);
    }
  }

  async function pay() {
    if (
      !ticket ||
      sending.current
    ) {
      return;
    }

    sending.current = true;

    lock(true);

    try {
      const data = await post(
        "direct",

        {
          action: "pay",

          release,

          ticket
        }
      );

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
          "Payment unavailable. Your order remains saved."
        );
      }

      window.location.assign(
        data.url
      );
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
        onChange={e =>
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
                Check the amount including
                delivery before paying.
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
            <p>Your cart is empty.</p>
          )}

          <fieldset
            disabled={busy || !!pending}
            className="space-y-3"
          >
            {lines.map(p => {
              const q =
                cart.get(p.id)!;

              const r = p.rules;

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
                    disabled={
                      q <= r.minimum
                    }
                    onClick={() =>
                      change(
                        p,
                        q - r.increment
                      )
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
                      q + r.increment >
                        r.maxOrder ||

                      !Number.isSafeInteger(
                        total +
                        p.priceMinor *
                        r.increment
                      )
                    }
                    onClick={() =>
                      change(
                        p,
                        q + r.increment
                      )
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
              onSubmit={e =>
                submit(
                  e,

                  (
                    e.nativeEvent as SubmitEvent
                  ).submitter?.id ===
                    "resend"
                )
              }
              className="space-y-4"
            >
              <p
                aria-live="polite"
                className="text-right text-xl font-bold"
              >
                Subtotal{" "}
                {money(total, currency)}
              </p>

              <p>
                One currency per cart.
                Up to 25 different products.
              </p>

              <h2 className="text-xl font-semibold">
                Checkout
              </h2>

              <fieldset
                disabled={busy || !!pending}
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
                    value={
                      rate ? index : -1
                    }
                    onChange={e =>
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
                        key={i}
                        value={i}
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
                      Full delivery address including
                      suburb, town and postal code

                      <input
                        className={input}
                        name="address"
                        required
                        maxLength={400}
                      />
                    </label>

                    <p>
                      Your address and phone will be
                      shared with the courier after
                      payment.
                    </p>
                  </>
                )}

                <p>
                  Delivery{" "}

                  {money(
                    rate?.minor ?? 0,
                    currency
                  )}

                  {" · "}Total{" "}

                  {Number.isSafeInteger(sum)
                    ? money(sum, currency)
                    : "Order too large"}
                </p>
              </fieldset>

              <p>
                The seller may email you about
                availability and delivery.
                Confirming an order takes no payment.
              </p>

              {pending && (
                <label>
                  Six-digit code sent to{" "}
                  {pending.email}

                  <input
                    className={input}
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    pattern="[0-9]{6}"
                    readOnly={busy || uncertain}
                    value={code}
                    onChange={e =>
                      enter(e.target.value)
                    }
                  />
                </label>
              )}

              <button
                disabled={
                  busy ||
                  !Number.isSafeInteger(sum)
                }
                className={button}
              >
                {busy
                  ? "Please wait…"
                  : uncertain
                    ? "Retry same order"
                    : pending
                      ? "Confirm order request"
                      : "Email verification code"}
              </button>

              {pending && !uncertain && (
                <>
                  <button
                    id="resend"
                    formNoValidate
                    disabled={busy}
                    className={button}
                  >
                    Resend code
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    className={button}
                    onClick={() => {
                      save(null);
                      enter("");
                      say("");
                    }}
                  >
                    Edit cart
                  </button>
                </>
              )}

              {uncertain && (
                <p>
                  Retry this same order or contact
                  the seller before starting
                  another order.
                </p>
              )}
            </form>
          )}
        </section>
      )}

      {!visible.length && (
        <p>No matching products.</p>
      )}

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map(p => {
          const r = p.rules;

          return (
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

              <p>
                Minimum {r.minimum}
                {" · "}
                Maximum {r.maximum}
                {" · "}
                Step {r.increment}
              </p>

              {r.available !== undefined && (
                <p>
                  {r.available} available
                </p>
              )}

              {r.backorders && (
                <p>
                  Backorders accepted
                </p>
              )}

              {cartEnabled && (
                <button
                  className={button}
                  disabled={
                    busy ||

                    !!pending ||

                    !r.maxOrder ||

                    cart.has(p.id) ||

                    lines.length >= 25 ||

                    (
                      !!currency &&
                      currency !== p.currency
                    ) ||

                    !Number.isSafeInteger(
                      total +
                      p.priceMinor *
                      r.minimum
                    )
                  }
                  onClick={() =>
                    change(p, r.minimum)
                  }
                >
                  {r.paused
                    ? "Ordering paused"
                    : !r.maxOrder
                      ? "Unavailable"
                      : cart.has(p.id)
                        ? "In cart"
                        : "Add " +
                          r.minimum +
                          " to cart"}
                </button>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
