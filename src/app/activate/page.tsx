"use client";

import Link from "next/link";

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
} from "../../lib/clientAuth";

import {
  useLanguage
} from "../../i18n/Language";

type Row = {
  id: string;

  app: string;

  store: string;

  status: string;

  end: number;

  usedAt: number | null;
};

type View = {
  admin: boolean;

  customer: boolean;

  company: string;

  partnerId: string;

  next: string;

  stores: {
    id: string;

    name: string;
  }[];

  stock: Row[];

  mine: Row[];
};

async function call(
  user: User,

  body: object
) {
  const res = await fetch(
    "/api/retail",

    {
      method: "POST",

      cache: "no-store",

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

  if (!res.ok) {
    throw Error(
      res.status === 404
        ? "Partner not found."
        : res.status === 409
          ? "Unavailable. Check the code, trial history, partner, outlet and product."
          : res.status === 400
            ? "Check the supplied details."
            : "Request not confirmed. Refresh before retrying."
    );
  }

  return res.json();
}

export default function Activate() {
  const {
    t,
    locale
  } = useLanguage();

  const [data, setData] =
    useState<View | null>(null);

  const [owner, setOwner] =
    useState("");

  const [email, setEmail] =
    useState("");

  const [codes, setCodes] =
    useState<string[]>([]);

  const [message, say] =
    useState("");

  const [busy, lock] =
    useState(false);

  const time = (ms: number) =>
    new Date(ms).toLocaleString(
      locale,

      {
        timeZone:
          "Africa/Johannesburg"
      }
    );

  useEffect(() => {
    const auth = clientAuth();

    if (!auth) {
      say("Accounts are offline.");

      return;
    }

    let version = 0;

    const stop = onAuthStateChanged(
      auth,

      async user => {
        const id = ++version;

        setData(null);

        setOwner("");

        setCodes([]);

        setEmail("");

        if (!user) {
          say(
            "Sign in with your verified account, then return here."
          );

          return;
        }

        say(t("loading"));

        try {
          const result = await call(
            user,

            {
              action: "view"
            }
          );

          if (id === version) {
            setData(result);

            setOwner(user.uid);

            say("");
          }
        } catch {
          if (id === version) {
            say(
              "Check verification, maintenance and database settings."
            );
          }
        }
      }
    );

    return () => {
      version++;

      stop();
    };
  }, []);

  async function run(
    action: string,

    fields: Record<string, unknown> = {}
  ) {
    const user =
      clientAuth()?.currentUser;

    if (
      !user ||
      owner !== user.uid ||
      busy ||
      codes.length
    ) {
      return;
    }

    const address = String(
      fields.email ?? email
    );

    lock(true);

    say("");

    let done = false;

    try {
      if (action !== "view") {
        const result = await call(
          user,

          {
            ...fields,

            action,

            partnerId:
              data?.partnerId
          }
        );

        if (
          clientAuth()?.currentUser !==
          user
        ) {
          return;
        }

        done = true;

        if (result.codes) {
          setCodes(result.codes);
        }

        say(
          result.expiresAt
            ? "Activated until " +
              time(result.expiresAt) +
              " SAST"
            : "Saved."
        );
      }

      const view = await call(
        user,

        {
          action: "view",

          email: address,

          after: fields.after
        }
      );

      if (
        clientAuth()?.currentUser ===
        user
      ) {
        setData(view);

        setEmail(address);
      }
    } catch (e) {
      if (
        clientAuth()?.currentUser ===
        user
      ) {
        say(
          done
            ? "Saved. Check the list again later."
            : e instanceof Error
              ? e.message
              : "Unavailable."
        );
      }
    } finally {
      lock(false);
    }
  }

  function submit(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    const form = e.currentTarget;

    const action =
      form.dataset.action!;

    const fields =
      Object.fromEntries(
        new FormData(form)
      );

    if (
      action === "issue" &&
      !confirm(
        "Issue " +
          fields.count +
          " codes for " +
          fields.app +
          " to " +
          data?.company +
          "?"
      )
    ) {
      return;
    }

    if (
      action === "redeem" &&
      !confirm(
        "Start the seven-day trial now?"
      )
    ) {
      return;
    }

    void run(action, fields);

    if (action === "redeem") {
      form.reset();
    }
  }

  const input =
    "block w-full rounded-xl bg-slate-950 p-3";

  const btn =
    "rounded-xl border border-cyan-300/40 p-3 text-cyan-200";

  const panel =
    "glass-panel space-y-3 break-words p-5";

  return (
    <section className="mx-auto max-w-4xl space-y-5 p-6">
      <h1 className="gradient-text text-4xl font-black">
        Retail licences
      </h1>

      <p role="status">
        {busy
          ? t("loading")
          : message}
      </p>

      {!data && (
        <Link href="/signin">
          {t("signIn")} →
        </Link>
      )}

      {codes.length > 0 && (
        <article className={panel}>
          <p>
            Save these securely now.

            Each line shows the reference
            followed by the private code.

            Only the code goes to the
            customer.

            Leaving this page loses
            this copy.
          </p>

          <textarea
            className={input}

            readOnly

            rows={8}

            value={
              codes.join("\n")
            }

            aria-label="Issued codes"
          />

          <a
            className={btn}

            download="retail-codes.txt"

            href={
              "data:text/plain;charset=utf-8," +
              encodeURIComponent(
                codes.join("\n")
              )
            }
          >
            Download codes
          </a>

          <button
            className={btn}

            onClick={() => {
              if (
                confirm(
                  "Saved your codes? Clear this copy?"
                )
              ) {
                setCodes([]);
              }
            }}
          >
            Clear
          </button>
        </article>
      )}

      {data && (
        <fieldset
          disabled={
            busy ||
            codes.length > 0
          }

          className="min-w-0 space-y-5"
        >
          {data.customer && (
            <form
              className={panel}

              data-action="redeem"

              onSubmit={submit}
            >
              <p>
                One seven-day retail trial
                per product and account.

                No automatic charge.
              </p>

              <label>
                Activation code

                <input
                  className={input}

                  name="code"

                  required

                  autoComplete="off"

                  maxLength={64}
                />
              </label>

              <button className={btn}>
                Activate trial
              </button>

              <Link href="/customer-portal">
                {" "}

                {t("customer")} →
              </Link>
            </form>
          )}

          {data.admin && (
            <form
              className={panel}

              data-action="view"

              onSubmit={submit}
            >
              <label>
                Partner sign-in email

                <input
                  className={input}

                  name="email"

                  type="email"

                  required
                />
              </label>

              <button className={btn}>
                Load partner
              </button>
            </form>
          )}

          {data.company && (
            <h2>
              {data.company}

              {" "}· {email}
            </h2>
          )}

          {data.admin &&
            data.stores.length > 0 && (
              <form
                key={data.partnerId}

                data-action="issue"

                className={panel}

                onSubmit={submit}
              >
                <label>
                  Outlet

                  <select
                    name="store"

                    className={input}
                  >
                    {data.stores.map(s => (
                      <option
                        key={s.id}

                        value={s.id}
                      >
                        {s.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Published product ID

                  <input
                    className={input}

                    name="app"

                    placeholder="salesai"

                    required
                  />
                </label>

                <label>
                  Quantity

                  <input
                    className={input}

                    type="number"

                    name="count"

                    min={1}

                    max={50}

                    defaultValue={1}

                    required
                  />
                </label>

                <label>
                  Days to redeem

                  <input
                    className={input}

                    type="number"

                    name="days"

                    min={1}

                    max={365}

                    defaultValue={90}

                    required
                  />
                </label>

                <button className={btn}>
                  Issue codes
                </button>
              </form>
            )}

          {data.admin &&
            data.company &&
            !data.stores.length && (
              <p>
                No enabled outlets
                available for issuance.
              </p>
            )}

          {(
            [
              "mine",
              "stock"
            ] as const
          ).map(
            key =>
              data[key].length > 0 && (
                <div
                  key={key}

                  className="space-y-3"
                >
                  <h2>
                    {key === "mine"
                      ? "My latest 50 activations"
                      : "Outlet allocations"}
                  </h2>

                  {data[key].map(r => (
                    <article
                      key={r.id}

                      className={panel}
                    >
                      <strong>
                        {r.app}

                        {" "}· {r.store}

                        {" "}· {r.status}
                      </strong>

                      <p>
                        {r.id.slice(0, 12)}

                        {" "}·{" "}

                        {r.usedAt
                          ? "Activated " +
                            time(r.usedAt) +
                            " · Trial ends"
                          : "Redeem by"}

                        {" "}

                        {time(r.end)}

                        {" "}SAST
                      </p>

                      {data.admin && (
                        <button
                          className={btn}

                          onClick={() => {
                            const action =
                              r.status ===
                              "Suspended"
                                ? "restore"
                                : "suspend";

                            const reason =
                              prompt(
                                action +
                                  " · Enter a reason"
                              );

                            if (
                              reason?.trim()
                            ) {
                              void run(
                                action,

                                {
                                  id: r.id,

                                  reason
                                }
                              );
                            }
                          }}
                        >
                          {r.status ===
                          "Suspended"
                            ? "Restore"
                            : "Suspend"}
                        </button>
                      )}
                    </article>
                  ))}
                </div>
              )
          )}

          {data.next && (
            <button
              className={btn}

              onClick={() =>
                run("view", {
                  after: data.next
                })
              }
            >
              Next 50 →
            </button>
          )}

          <button
            className={btn}

            onClick={() =>
              run("view")
            }
          >
            Refresh
          </button>
        </fieldset>
      )}
    </section>
  );
}
