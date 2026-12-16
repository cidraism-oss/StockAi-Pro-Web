"use client";

import {
  useEffect,
  useState,
  type FormEvent
} from "react";

import {
  onAuthStateChanged
} from "firebase/auth";

import {
  clientAuth
} from "../../../../lib/clientAuth";

import {
  useLanguage
} from "../../../../i18n/Language";

type Row = {
  uid: string;
  name: string;
  company: string;
  email: string;
};

type Item = {
  title: string;
  status: string;
  plan: string;
  seats: number | null;
  test: boolean;
  reference: string;
  time: number | null;
  amount: number | null;
  currency: string;
};

type Detail = Row & {
  phone: string;

  balance: number | null;

  used: number | null;

  disabled: boolean | null;

  canChange: boolean;

  partial: boolean;

  subscriptions: Item[];

  projects: Item[];

  licences: Item[];

  payments: Item[];

  history: {
    at: number;
    actor: string;
    action: string;
    note: string;
    result: string;
  }[];
};

export default function Customers() {
  const {
    t,
    money,
    date,
    number
  } = useLanguage();

  const [owner, setOwner] =
    useState("");

  const [rows, setRows] =
    useState<Row[]>([]);

  const [term, setTerm] =
    useState("");

  const [next, setNext] =
    useState("");

  const [d, show] =
    useState<Detail | null>(null);

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState(t("loading"));

  useEffect(() => {
    const auth = clientAuth();

    if (!auth) {
      say("Accounts are offline.");

      return;
    }

    return onAuthStateChanged(
      auth,
      user => {
        if (!user) {
          location.replace("/signin");

          return;
        }

        setOwner(user.uid);

        setRows([]);

        show(null);

        setNext("");

        say("");
      }
    );
  }, []);

  async function run(
    body: Record<string, string>
  ) {
    const user =
      clientAuth()?.currentUser;

    if (
      !user ||
      user.uid !== owner ||
      busy
    ) {
      return;
    }

    lock(true);

    say("");

    async function call(
      payload: object
    ) {
      const res = await fetch(
        "/api/admin/customers",

        {
          method: "POST",

          cache: "no-store",

          body: JSON.stringify(
            payload
          ),

          headers: {
            Authorization:
              "Bearer " +
              (
                await user!.getIdToken()
              ),

            "Content-Type":
              "application/json"
          }
        }
      );

      if (!res.ok) {
        throw Error();
      }

      return res.json();
    }

    try {
      if (body.action === "search") {
        const page = await call(body);

        if (
          clientAuth()?.currentUser !==
          user
        ) {
          return;
        }

        show(null);

        setRows(page.rows);

        setNext(page.next);

        setTerm(body.term);

        say(
          page.rows.length
            ? ""
            : page.next
              ? "No matches here. Continue searching."
              : "No matches on this page."
        );
      } else {
        if (
          body.action !== "detail"
        ) {
          await call(body);
        }

        const detail = await call({
          action: "detail",
          uid: body.uid
        });

        if (
          clientAuth()?.currentUser ===
          user
        ) {
          show(detail);
        }
      }
    } catch {
      say(
        "Request not confirmed. Check access and reopen the customer before retrying."
      );
    } finally {
      lock(false);
    }
  }

  function save(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    if (!d) return;

    const action = (
      e.nativeEvent as SubmitEvent
    ).submitter?.getAttribute(
      "value"
    );

    const note = String(
      new FormData(
        e.currentTarget
      ).get("note") || ""
    ).trim();

    if (!note || !action) {
      return;
    }

    if (
      action !== "note" &&
      !confirm(
        action +
          " sign-in for " +
          (d.email || d.uid) +
          "? Billing stays unchanged."
      )
    ) {
      return;
    }

    void run({
      action,
      uid: d.uid,
      note
    });
  }

  const panel =
    "glass-panel space-y-3 break-words p-5";

  const button =
    "rounded-xl border border-cyan-300/40 px-4 py-2 text-cyan-200 disabled:opacity-50";

  return (
    <section className="mx-auto max-w-6xl space-y-5 px-6 py-8">
      <h1 className="gradient-text text-4xl font-black">
        Customers
      </h1>

      <p role="status">
        {busy
          ? t("loading")
          : message}
      </p>

      {owner && (
        <fieldset
          disabled={busy}
          className="min-w-0 space-y-5"
        >
          <form
            className="flex flex-wrap gap-3"

            onSubmit={e => {
              e.preventDefault();

              void run({
                action: "search",

                term: String(
                  new FormData(
                    e.currentTarget
                  ).get("term") || ""
                )
              });
            }}
          >
            <input
              className="min-w-0 flex-1 rounded-xl bg-slate-950 p-3"

              name="term"

              aria-label="Customer search"

              placeholder="Name, company, email or ID"
            />

            <button className={button}>
              Search
            </button>
          </form>

          <p>
            Search checks 100 profiles at
            a time. Leave blank to browse.
          </p>

          {!d ? (
            <>
              {rows.map(r => (
                <button
                  key={r.uid}

                  className={
                    panel +
                    " block w-full text-left"
                  }

                  onClick={() =>
                    run({
                      action: "detail",
                      uid: r.uid
                    })
                  }
                >
                  {r.company ||
                    r.name ||
                    r.uid}

                  {" "}· {r.name}

                  {" "}· {r.email}
                </button>
              ))}

              {next && (
                <button
                  className={button}

                  onClick={() =>
                    run({
                      action: "search",
                      term,
                      after: next
                    })
                  }
                >
                  Check next 100 →
                </button>
              )}
            </>
          ) : (
            <>
              <button
                className={button}

                onClick={() =>
                  show(null)
                }
              >
                ← Results
              </button>

              <article className={panel}>
                <h2 className="text-2xl font-bold">
                  {d.company ||
                    d.name ||
                    d.uid}
                </h2>

                <p>
                  {d.name}

                  {" "}· {d.email}

                  {" "}· {d.phone}
                </p>

                <p>
                  Account ID · {d.uid}
                </p>

                <p>
                  Sign-in ·{" "}

                  {d.disabled === null
                    ? "No linked account"
                    : d.disabled
                      ? "Suspended"
                      : "Enabled"}
                </p>

                <p>
                  AI credits · Available{" "}

                  {d.balance === null
                    ? "—"
                    : number(d.balance)}

                  {" "}· Used{" "}

                  {d.used === null
                    ? "—"
                    : number(d.used)}
                </p>
              </article>

              {d.partial && (
                <p>
                  Showing up to 50 entries
                  per section, with newest
                  payments first.
                </p>
              )}

              <div className="grid gap-4 lg:grid-cols-2">
                {(
                  [
                    "subscriptions",
                    "projects",
                    "licences",
                    "payments"
                  ] as const
                ).map(key => (
                  <article
                    className={panel}
                    key={key}
                  >
                    <h2 className="text-xl font-bold capitalize">
                      {key}
                    </h2>

                    {!d[key].length && (
                      <p>
                        No records found.
                      </p>
                    )}

                    {d[key].map(
                      (item, i) => (
                        <p
                          key={i}
                          className="border-t border-white/10 pt-3"
                        >
                          {[
                            item.test
                              ? "TEST"
                              : "",

                            item.title,

                            item.plan,

                            item.status,

                            key === "licences"
                              ? "Activated"
                              : "",

                            item.seats === null
                              ? ""
                              : number(
                                  item.seats
                                ) + " seats",

                            item.time === null
                              ? ""
                              : date(
                                  item.time
                                ),

                            key === "payments" &&
                            item.amount !== null &&
                            /^[A-Z]{3}$/.test(
                              item.currency
                            )
                              ? money(
                                  item.amount,
                                  item.currency
                                )
                              : "",

                            item.reference
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      )
                    )}
                  </article>
                ))}
              </div>

              <form
                key={
                  d.uid +
                  "-" +
                  d.history[0]?.at
                }

                className={panel}

                onSubmit={save}
              >
                <label>
                  Internal note or reason
                  for account change

                  <textarea
                    className="block w-full rounded-xl bg-slate-950 p-3"

                    name="note"

                    required

                    maxLength={2000}
                  />
                </label>

                <button
                  value="note"
                  className={button}
                >
                  {t("save")}
                </button>

                {d.canChange && (
                  <button
                    className={button}

                    value={
                      d.disabled
                        ? "restore"
                        : "suspend"
                    }
                  >
                    {d.disabled
                      ? "Restore sign-in"
                      : "Suspend sign-in"}
                  </button>
                )}

                <p>
                  Sign-in changes do not
                  cancel billing or
                  subscriptions.
                </p>
              </form>

              <article className={panel}>
                <h2>
                  Latest 30 administrative
                  entries
                </h2>

                {d.history.map(
                  (h, i) => (
                    <p key={i}>
                      {date(h.at)}

                      {" "}· {h.actor}

                      {" "}· {h.action}

                      {" "}· {h.result}

                      {" "}· {h.note}
                    </p>
                  )
                )}
              </article>
            </>
          )}
        </fieldset>
      )}
    </section>
  );
}
