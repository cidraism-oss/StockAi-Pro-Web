"use client";

import {
  useEffect,
  useState,
  type FormEvent
} from "react";

import {
  onAuthStateChanged,
  signOut
} from "firebase/auth";

import {
  clientAuth
} from "../../lib/clientAuth";

import {
  useLanguage
} from "../../i18n/Language";

import type {
  Quote
} from "../../lib/quotes";

type Page = {
  threshold: number;
  items: Quote[];
  more: boolean;
};

function parse(value: string) {
  if (
    !/^\d+(\.\d{1,2})?$/.test(value)
  ) {
    throw Error("amount");
  }

  const n = Math.round(
    Number(value) * 100
  );

  if (!Number.isSafeInteger(n)) {
    throw Error("amount");
  }

  return n;
}

function Review({
  q,
  save,
  busy
}: {
  q: Quote;
  save: (body: object) => void;
  busy: boolean;
}) {
  const { money, date } =
    useLanguage();

  const rand = (n: number) =>
    money(n / 100);

  const d = q.decision;

  const [prices, setPrices] =
    useState(
      q.lines.map((l, i) =>
        (
          (d?.prices[i] ?? l.price) /
          100
        ).toFixed(2)
      )
    );

  const [override, setOverride] =
    useState(
      d
        ? (d.total / 100).toFixed(2)
        : ""
    );

  const [monthly, setMonthly] =
    useState(
      (
        (d?.monthly ?? q.monthly) /
        100
      ).toFixed(2)
    );

  const cost = q.lines.reduce(
    (a, l) => a + l.cost,
    0
  );

  const original = q.lines.reduce(
    (a, l) => a + l.price,
    0
  );

  function amounts() {
    try {
      const values = prices.map(parse);

      const subtotal = values.reduce(
        (a, b) => a + b,
        0
      );

      if (
        !Number.isSafeInteger(subtotal)
      ) {
        return null;
      }

      return {
        prices: values,

        total: override
          ? parse(override)
          : subtotal,

        monthly: parse(monthly)
      };
    } catch {
      return null;
    }
  }

  const a = amounts();

  function decide(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    const action = (
      e.nativeEvent as SubmitEvent
    ).submitter?.getAttribute("value");

    const note = String(
      new FormData(
        e.currentTarget
      ).get("note") || ""
    ).trim();

    if (
      a &&
      action &&
      note &&
      confirm(
        action +
          " · " +
          q.title +
          " · " +
          rand(a.total) +
          "?"
      )
    ) {
      save({
        id: q.id,
        action,
        note,
        ...a
      });
    }
  }

  const input =
    "block w-full rounded-lg bg-slate-950 p-2 text-white";

  return (
    <details className="glass-panel break-words p-5">
      <summary className="cursor-pointer font-bold text-cyan-200">
        {q.customer}

        {" "}· {q.title}

        {" "}· {rand(original)}

        {" "}· {q.status}
      </summary>

      <form
        onSubmit={decide}
        className="mt-5 space-y-4"
      >
        <p>
          {q.engine}

          {" "}· {q.id}

          {" "}· {date(q.created)}

          {" "}· Threshold{" "}
          {rand(q.threshold)}
        </p>

        <p className="whitespace-pre-wrap">
          {q.reason}
        </p>

        <fieldset
          disabled={
            busy ||
            q.status !== "pending"
          }
          className="space-y-4"
        >
          {q.lines.map((l, i) => (
            <label
              key={i}
              className="block"
            >
              {l.label}

              {" "}· Cost{" "}
              {rand(l.cost)}

              {" "}· Suggested{" "}
              {rand(l.price)}

              <input
                className={input}
                inputMode="decimal"
                value={prices[i]}

                onChange={e =>
                  setPrices(
                    prices.map((p, j) =>
                      i === j
                        ? e.target.value
                        : p
                    )
                  )
                }
              />
            </label>
          ))}

          <label className="block">
            Final once-off price in rand
            (blank uses edited items)

            <input
              className={input}
              inputMode="decimal"
              value={override}

              onChange={e =>
                setOverride(
                  e.target.value
                )
              }
            />
          </label>

          <label className="block">
            Monthly selling price in rand

            {" "}· Suggested{" "}
            {rand(q.monthly)}

            <input
              className={input}
              inputMode="decimal"
              value={monthly}

              onChange={e =>
                setMonthly(
                  e.target.value
                )
              }
            />
          </label>

          {a ? (
            <div className="rounded-xl bg-cyan-950/60 p-4">
              <p>
                Build cost{" "}
                {rand(cost)}

                {" "}· Final price{" "}
                {rand(a.total)}
              </p>

              <p>
                Estimated gross profit{" "}
                {rand(a.total - cost)}

                {" "}· Margin{" "}

                {a.total
                  ? (
                      (
                        (a.total - cost) /
                        a.total
                      ) * 100
                    ).toFixed(1) + "%"
                  : "—"}
              </p>

              <p>
                Monthly cost{" "}
                {rand(q.runningCost)}

                {" "}· Monthly gross profit{" "}

                {rand(
                  a.monthly -
                  q.runningCost
                )}
              </p>

              {override && (
                <p>
                  Final price overrides
                  the item total.
                </p>
              )}

              {(
                a.total < cost ||
                a.monthly < q.runningCost
              ) && (
                <strong className="text-amber-200">
                  Below estimated cost
                </strong>
              )}
            </div>
          ) : (
            <p>
              Enter rand amounts with
              up to two decimal places.
            </p>
          )}

          {q.status === "pending" && (
            <>
              <label className="block">
                Internal decision note

                <textarea
                  className={input}
                  name="note"
                  maxLength={2000}
                  required
                />
              </label>

              <div className="flex flex-wrap gap-3">
                {Object.entries({
                  approved: "Approve",

                  recalculate:
                    "Request recalculation",

                  clarify:
                    "Request information",

                  rejected: "Reject"
                }).map(
                  ([key, label]) => (
                    <button
                      key={key}
                      value={key}
                      disabled={!a}
                      className="rounded-xl border p-3"
                    >
                      {label}
                    </button>
                  )
                )}
              </div>
            </>
          )}
        </fieldset>

        {d && (
          <p>
            {date(d.at)}

            {" "}· {d.actor}

            {" "}· {d.note}
          </p>
        )}
      </form>
    </details>
  );
}

export default function AdminPortal() {
  const { t, money } = useLanguage();

  const [page, setPage] =
    useState<Page | null>(null);

  const [message, setMessage] =
    useState(t("loading"));

  const [busy, setBusy] =
    useState(false);

  const [owner, setOwner] =
    useState("");

  const history =
    typeof window !== "undefined" &&
    location.search.includes("history");

  useEffect(() => {
    let active = true;

    const auth = clientAuth();

    if (!auth) {
      setMessage(
        "Accounts are offline."
      );

      return;
    }

    const stop = onAuthStateChanged(
      auth,
      async user => {
        if (!user) {
          location.replace("/signin");
          return;
        }

        setPage(null);

        try {
          const res = await fetch(
            "/api/admin/quotes" +
              location.search,

            {
              cache: "no-store",

              headers: {
                Authorization:
                  "Bearer " +
                  (await user.getIdToken())
              }
            }
          );

          if (!res.ok) throw Error();

          const data = await res.json();

          if (
            active &&
            auth.currentUser === user
          ) {
            setOwner(user.uid);

            setPage(data);

            setMessage("");
          }
        } catch {
          if (active) {
            setMessage(
              "Admin access or quote data unavailable."
            );
          }
        }
      }
    );

    return () => {
      active = false;
      stop();
    };
  }, []);

  async function save(body: object) {
    const user =
      clientAuth()?.currentUser;

    if (
      !user ||
      user.uid !== owner ||
      busy
    ) {
      return;
    }

    setBusy(true);

    try {
      const res = await fetch(
        "/api/admin/quotes",

        {
          method: "POST",

          headers: {
            Authorization:
              "Bearer " +
              (await user.getIdToken()),

            "Content-Type":
              "application/json"
          },

          body: JSON.stringify(body)
        }
      );

      if (!res.ok) throw Error();

      location.assign("/admin-portal");
    } catch {
      setMessage(
        "Save not confirmed. Refresh to check the current record."
      );

      setBusy(false);
    }
  }

  return (
    <section className="mx-auto max-w-4xl space-y-5 p-6">
      <h1 className="gradient-text text-4xl font-black">
        {t("admin")} · Build quotes
      </h1>

      <p role="status">
        {message}
      </p>

      <nav className="flex flex-wrap gap-5 text-cyan-200">
        <a href="/admin-portal">
          Pending
        </a>

        <a href="?history=1">
          All estimates
        </a>

        <a href="/signin">
          {t("signIn")}
        </a>

        {owner && (
          <button
            onClick={async () => {
              await signOut(
                clientAuth()!
              );
            }}
          >
            {t("signOut")}
          </button>
        )}
      </nav>

      {page && (
        <>
          <details className="glass-panel p-5">
            <summary>
              Per-build threshold

              {" "}·{" "}

              {money(
                page.threshold / 100
              )}
            </summary>

            <form
              className="mt-4 space-y-3"

              onSubmit={e => {
                e.preventDefault();

                const form =
                  new FormData(
                    e.currentTarget
                  );

                try {
                  const value = parse(
                    String(
                      form.get("value")
                    )
                  );

                  if (
                    confirm(
                      "Apply " +
                        money(value / 100) +
                        " to future estimates?"
                    )
                  ) {
                    save({
                      action: "threshold",

                      value,

                      before:
                        page.threshold,

                      note:
                        form.get("note")
                    });
                  }
                } catch {
                  setMessage(
                    "Enter a valid rand amount."
                  );
                }
              }}
            >
              <label>
                New threshold in rand

                <input
                  className="block bg-slate-950 p-2"
                  name="value"
                  inputMode="decimal"
                  required
                />
              </label>

              <label>
                Reason

                <input
                  className="block bg-slate-950 p-2"
                  name="note"
                  maxLength={2000}
                  required
                />
              </label>

              <button disabled={busy}>
                {t("save")}
              </button>
            </form>
          </details>

          {!page.items.length && (
            <p>
              No estimates in this view.
            </p>
          )}

          {page.items.map(q => (
            <Review
              key={q.id}
              q={q}
              busy={busy}
              save={save}
            />
          ))}

          {page.more && (
            <a
              className="block"

              href={
                "?" +
                (
                  history
                    ? "history=1&"
                    : ""
                ) +
                "after=" +
                page.items[9].id
              }
            >
              Next 10 →
            </a>
          )}
        </>
      )}
    </section>
  );
}
