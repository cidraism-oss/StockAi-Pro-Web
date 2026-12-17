"use client";

import {
  useEffect,
  useState,
  type FormEvent
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

type Rate = {
  cost: number;
  price: number;
  runningCost: number;
  monthly: number;
  verified: boolean;
};

type Dashboard = {
  version: number;

  threshold: number;

  rates: Record<string, Rate>;

  ids: string[];

  pending: {
    id: string;
    reason: string;
    version: number;
  }[];

  changes: {
    at: number;
    id: string;
    note: string;
    before?: Rate;
    after?: Rate;
  }[];
};

type Ticket = {
  id: string;
  fingerprint: string;
  scope: string;
  engine: string;
  checks: string[];
  features: string[];
};

type Preview = Rate & {
  digest: string;

  threshold: number;

  status: string;

  rows: (
    Rate & {
      label: string;
    }
  )[];
};

const money = (
  n: number
) =>
  "R" + (n / 100).toFixed(2);

const input =
  "block w-full rounded bg-slate-800 p-2";

const button =
  "rounded bg-cyan-300 px-4 py-2 text-black disabled:opacity-50";

function margin(
  price: number,
  cost: number
) {
  return (
    money(price - cost) +

    (
      price
        ? " (" +

          (
            (price - cost) *
            100 /
            price
          ).toFixed(1) +

          "%)"

        : ""
    )
  );
}

async function api(
  user: User,
  body?: object
) {
  const res = await fetch(
    "/api/admin/pricing",

    {
      method:
        body ? "POST" : "GET",

      cache: "no-store",

      headers: {
        Authorization:
          "Bearer " +
          await user.getIdToken(),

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

  if (!res.ok) {
    throw Error(
      data.error ||
      "Request failed."
    );
  }

  return data;
}

function Panel({
  user
}: {
  user: User;
}) {
  const [data, set] =
    useState<Dashboard>();

  const [id, select] =
    useState("website");

  const [ticket, open] =
    useState<Ticket>();

  const [preview, show] =
    useState<Preview>();

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("Loading…");

  useEffect(() => {
    let active = true;

    api(user)
      .then(d => {
        if (active) {
          set(d);

          say("");
        }
      })
      .catch(e => {
        if (active) {
          say(e.message);
        }
      });

    return () => {
      active = false;
    };
  }, [user]);

  async function send(
    action: string,
    values: object
  ) {
    if (busy || !data) return;

    lock(true);

    say("");

    try {
      const response = await api(
        user,

        {
          ...values,

          action,

          version:
            data.version
        }
      );

      if (action === "view") {
        open(response);

        show(undefined);
      } else if (
        action === "preview"
      ) {
        show(response);
      } else {
        show(undefined);

        if (action === "issue") {
          open(undefined);
        }

        if (
          action === "rate" &&
          id === "+"
        ) {
          select("website");
        }

        set(await api(user));

        say(
          action === "rate"
            ? "Rate saved."
            : "Quotation status · " +
              response.status
        );
      }
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Reload and check."
      );
    } finally {
      lock(false);
    }
  }

  if (!data) {
    return <p>{message}</p>;
  }

  const r = data.rates[id];

  const defaults: Record<
    string,
    number[]
  > = {
    website: [49900, 12500],

    extraPage: [4900, 0],

    subdomain: [0, 5000]
  };

  function saveRate(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    const f = new FormData(
      e.currentTarget
    );

    const amount = (
      k: string
    ) =>
      Math.round(
        Number(f.get(k)) * 100
      );

    void send("rate", {
      create: id === "+",

      id:
        id === "+"
          ? f.get("custom")
          : id,

      cost: amount("cost"),

      price: amount("price"),

      runningCost:
        amount("runningCost"),

      monthly:
        amount("monthly"),

      verified:
        f.has("verified"),

      note:
        f.get("note")
    });
  }

  return (
    <fieldset
      disabled={busy}
      className="space-y-6"
    >
      <p>
        Rate card v{data.version}
        {" · "}
        Approval threshold{" "}
        {money(data.threshold)}
      </p>

      <p
        role="status"
        className="text-amber-200"
      >
        {busy ? "Working…" : message}
      </p>

      <h2 className="text-xl">
        Rates in rand
      </h2>

      <select
        aria-label="Rate"
        className={input}
        value={id}
        onChange={e =>
          select(e.target.value)
        }
      >
        {Array.from(
          new Set([
            ...data.ids,

            ...Object.keys(
              data.rates
            )
          ])
        ).map(k => (
          <option
            key={k}
            value={k}
          >
            {k}
            {" · "}

            {
              data.rates[k]?.verified
                ? "Verified"
                : "Needs review"
            }
          </option>
        ))}

        <option value="+">
          Add custom rate
        </option>
      </select>

      <form
        key={id + data.version}
        onSubmit={saveRate}
        className="space-y-3"
      >
        {id === "+" && (
          <label>
            Unique code, e.g.
            custom_migration

            <input
              required
              name="custom"
              pattern="custom_[a-z0-9_]{1,60}"
              className={input}
            />
          </label>
        )}

        {(
          [
            "cost",
            "price",
            "runningCost",
            "monthly"
          ] as const
        ).map((k, i) => {
          const n =
            r?.[k] ??

            (
              i === 1
                ? defaults[id]?.[0]

                : i === 3
                  ? defaults[id]?.[1]

                  : undefined
            );

          return (
            <label
              key={k}
              className="block"
            >
              {
                [
                  "Once-off cost",

                  "Once-off selling price",

                  "Monthly cost",

                  "Monthly selling price"
                ][i]
              }

              <input
                type="number"
                name={k}
                required
                min="0"
                step="0.01"
                className={input}
                defaultValue={
                  n === undefined
                    ? ""
                    : n / 100
                }
              />
            </label>
          );
        })}

        <input
          name="note"
          required
          maxLength={800}
          placeholder="Reason for this rate"
          className={input}
        />

        <label className="block">
          <input
            type="checkbox"
            name="verified"
            defaultChecked={
              r?.verified
            }
          />

          {" "}Verified for future quotes
        </label>

        <button className={button}>
          Save rate
        </button>
      </form>

      <h2 className="text-xl">
        Open pricing requests · up to 50
      </h2>

      {!data.pending.length && (
        <p>No open requests.</p>
      )}

      {data.pending.map(t => (
        <button
          className="block text-cyan-200 underline"
          key={t.id}
          onClick={() =>
            send("view", {
              id: t.id
            })
          }
        >
          Brief v{t.version}

          {" · "}

          {t.id.slice(-8)}

          {" · "}

          {t.reason}
        </button>
      ))}

      {ticket && (
        <form
          key={ticket.id}
          className="space-y-4"
          onChange={() =>
            show(undefined)
          }
          onSubmit={e => {
            e.preventDefault();

            const f = new FormData(
              e.currentTarget
            );

            const extras =
              Object.keys(data.rates)
                .filter(
                  k =>
                    k.startsWith(
                      "custom_"
                    ) &&

                    Number(f.get(k)) > 0
                )
                .map(id => ({
                  id,

                  units:
                    Number(f.get(id))
                }));

            const issue = !!preview;

            if (
              issue &&

              !window.confirm(
                "Confirm scope, dependencies, provider costs and selling prices?"
              )
            ) {
              return;
            }

            void send(
              issue
                ? "issue"
                : "preview",

              {
                id: ticket.id,

                fingerprint:
                  ticket.fingerprint,

                extras,

                pages:
                  Number(f.get("pages")),

                domain:
                  f.get("domain"),

                note:
                  f.get("note"),

                confirm: issue,

                digest:
                  preview?.digest
              }
            );
          }}
        >
          <h3>
            {ticket.engine}

            {" · "}

            {
              ticket.features.join(
                ", "
              )
            }
          </h3>

          <p className="whitespace-pre-wrap break-words">
            {ticket.scope}
          </p>

          {ticket.checks.map(c => (
            <p
              key={c}
              className="text-amber-200"
            >
              {c}
            </p>
          ))}

          {ticket.engine ===
            "website" && (
              <>
                <label>
                  Page count

                  <input
                    className={input}
                    type="number"
                    min="1"
                    required
                    name="pages"
                  />
                </label>

                <select
                  required
                  name="domain"
                  aria-label="Domain"
                  className={input}
                >
                  <option value="">
                    Choose domain arrangement
                  </option>

                  <option value="existing">
                    Existing domain
                  </option>

                  <option value="subdomain">
                    StockAI-Pro subdomain
                  </option>
                </select>
              </>
            )}

          {Object.keys(data.rates)
            .filter(
              k =>
                k.startsWith(
                  "custom_"
                )
            )
            .map(k => (
              <label key={k}>
                {k} units

                <input
                  className={input}
                  name={k}
                  type="number"
                  min="0"
                  max="100000"
                />
              </label>
            ))}

          <textarea
            required
            name="note"
            maxLength={800}
            className={input}
            placeholder="Explain cost drivers and how you resolved outstanding checks"
          />

          {preview && (
            <>
              {preview.rows.map(
                row => (
                  <p key={row.label}>
                    {row.label}

                    {" · "}

                    {money(row.price)}
                    {" "}once

                    {" · "}

                    {money(row.monthly)}
                    /month
                  </p>
                )
              )}

              <p>
                Once-off{" "}

                {money(preview.price)}

                {" · Gross profit "}

                {
                  margin(
                    preview.price,

                    preview.cost
                  )
                }
              </p>

              <p>
                Monthly{" "}

                {money(preview.monthly)}

                {" · Gross profit "}

                {
                  margin(
                    preview.monthly,

                    preview.runningCost
                  )
                }
              </p>

              <p>
                Approval route ·{" "}
                {preview.status}
              </p>
            </>
          )}

          <button className={button}>
            {
              preview
                ? "Confirm and submit quote"
                : "Preview quote"
            }
          </button>
        </form>
      )}

      <h2 className="text-xl">
        Latest 15 changes
      </h2>

      {data.changes.map(
        (c, i) => (
          <details key={i}>
            <summary className="break-all">
              {
                new Date(
                  c.at
                ).toLocaleString()
              }

              {" · "}

              {c.id}
            </summary>

            <p>{c.note}</p>

            {[
              c.before,
              c.after
            ].map(
              (v, j) =>
                v && (
                  <p key={j}>
                    {
                      j
                        ? "After"
                        : "Before"
                    }

                    {" · Cost "}

                    {money(v.cost)}

                    {" / "}

                    {money(v.runningCost)}
                    {" "}monthly

                    {" · Price "}

                    {money(v.price)}

                    {" / "}

                    {money(v.monthly)}
                    {" "}monthly
                  </p>
                )
            )}
          </details>
        )
      )}
    </fieldset>
  );
}

export default function Pricing() {
  const [user, setUser] =
    useState<User | null>(null);

  useEffect(() => {
    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,
        setUser
      );
    }
  }, []);

  return (
    <main className="mx-auto max-w-3xl space-y-5 px-6 py-12 text-white">
      <h1 className="text-3xl">
        Development pricing
      </h1>

      {user ? (
        <Panel
          key={user.uid}
          user={user}
        />
      ) : (
        <p>
          Sign in with your owner account.
        </p>
      )}
    </main>
  );
}
