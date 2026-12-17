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

type Result = {
  id: string;
  version: number;
  status: string;
  engine?: string;
  key?: string;
  summary?: string;
  maxPages?: number;
  packageText?: string;

  lines?: {
    label: string;
    price: number;
  }[];

  monthly?: number;
  price?: number;
};

const zar = (
  n: number
) =>
  (n / 100).toLocaleString(
    "en-ZA",

    {
      style: "currency",

      currency: "ZAR"
    }
  );

type Receipt = {
  project: string;
  status: string;
  acceptedAt: number;
  price: number;
  monthly: number;
};

type Offer = {
  digest: string;
  scope: string;
  mode: string;
  version: number;
  price: number;
  monthly: number;
  pages: number | null;
  domain: string | null;
  websiteTerms: string;

  lines: {
    label: string;
    price: number;
  }[];

  adjustment: number;
};

function Acceptance({
  user,
  id
}: {
  user: User;
  id: string;
}) {
  const [offer, setOffer] =
    useState<Offer>();

  const [receipt, setReceipt] =
    useState<Receipt>();

  const [checked, check] =
    useState(false);

  const [busy, lock] =
    useState(false);

  const [error, say] =
    useState("");

  async function review(
    submit: boolean
  ) {
    if (
      busy ||

      (
        submit &&
        (!checked || !offer)
      )
    ) {
      return;
    }

    lock(true);

    say("");

    try {
      const res = await fetch(
        "/api/portal/accept" +

        (
          submit

            ? ""

            : "?id=" + id
        ),

        {
          method:
            submit ? "POST" : "GET",

          cache: "no-store",

          headers: {
            Authorization:
              "Bearer " +
              await user.getIdToken(),

            "Content-Type":
              "application/json"
          },

          body:
            submit

              ? JSON.stringify({
                  id,

                  digest:
                    offer?.digest,

                  confirm: true
                })

              : undefined
        }
      );

      const result =
        await res.json();

      if (!res.ok) {
        throw Error(
          result.error ||
          "Please reload."
        );
      }

      if (result.receipt) {
        setReceipt(
          result.receipt
        );
      } else {
        setOffer(result);
      }
    } catch (e) {
      setOffer(undefined);

      say(
        e instanceof Error

          ? e.message

          : "Check your agreement before retrying."
      );
    } finally {
      check(false);

      lock(false);
    }
  }

  if (receipt) {
    return (
      <div className="space-y-2 break-words text-cyan-200">
        <h3>
          {receipt.status}
        </h3>

        <p>
          Project reference ·{" "}
          {receipt.project}
        </p>

        <p>
          {
            new Date(
              receipt.acceptedAt
            ).toLocaleString()
          }

          {" · "}

          {zar(receipt.price)}
          {" "}once

          {" · "}

          {zar(receipt.monthly)}
          {" "}monthly
        </p>

        <p>
          No payment has been collected
          through this form.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4 border-t border-cyan-900 pt-4">
      <button
        disabled={busy}

        onClick={() =>
          review(false)
        }

        className="text-cyan-200 underline"
      >
        Review final quote or retrieve receipt
      </button>

      {offer && (
        <>
          <h3>
            Confirm brief v{offer.version}
          </h3>

          <details>
            <summary>
              Read confirmed scope
            </summary>

            <p className="whitespace-pre-wrap break-words">
              {offer.scope}
            </p>
          </details>

          {offer.pages && (
            <p>
              {offer.pages} pages
              {" · "}

              {offer.domain}
              {" · "}

              {offer.websiteTerms}
            </p>
          )}

          {offer.lines.map(
            (line, i) => (
              <p key={i}>
                {line.label}

                {" · "}

                {zar(line.price)}
              </p>
            )
          )}

          {offer.adjustment !== 0 && (
            <p>
              Adjustment ·{" "}

              {zar(offer.adjustment)}
            </p>
          )}

          <strong>
            {zar(offer.price)}
            {" "}once

            {" · "}

            {zar(offer.monthly)}
            {" "}monthly
          </strong>

          <p>
            {
              offer.mode === "test"

                ? "Test only. Confirming queues a demo without payment."

                : "Acceptance records your agreement. Development waits for verified payment. No payment is taken here."
            }
          </p>

          <label className="block">
            <input
              type="checkbox"

              checked={checked}

              disabled={busy}

              onChange={e =>
                check(
                  e.target.checked
                )
              }
            />

            {" "}

            I accept this scope and the
            displayed once-off and
            monthly amounts.
          </label>

          <button
            className="rounded bg-cyan-300 px-4 py-2 text-black disabled:opacity-50"

            disabled={
              !checked || busy
            }

            onClick={() =>
              review(true)
            }
          >
            {
              offer.mode === "test"

                ? "Queue test demo"

                : "Accept quotation"
            }
          </button>
        </>
      )}

      <p role="status">
        {
          busy

            ? "Checking agreement…"

            : error
        }
      </p>
    </div>
  );
}

function Estimate({
  user
}: {
  user: User;
}) {
  const [data, set] =
    useState<Result>();

  const [busy, lock] =
    useState(false);

  const [error, say] =
    useState("");

  const [pages, count] =
    useState("");

  const [domain, select] =
    useState("");

  const [confirmed, agree] =
    useState(false);

  const website =
    data?.engine === "website";

  async function load(
    standard?: boolean
  ) {
    if (busy) return;

    lock(true);

    say("");

    try {
      const post =
        standard !== undefined;

      const res = await fetch(
        "/api/portal/estimate",

        {
          method:
            post ? "POST" : "GET",

          cache: "no-store",

          headers: {
            Authorization:
              "Bearer " +
              await user.getIdToken(),

            "Content-Type":
              "application/json"
          },

          body:
            post

              ? JSON.stringify({
                  id: data?.id,

                  key: data?.key,

                  confirm: true,

                  standard,

                  pages:
                    Number(pages),

                  domain
                })

              : undefined
        }
      );

      const result =
        await res.json();

      if (!res.ok) {
        throw Error(
          result.error ||
          "Please reload."
        );
      }

      set(result);

      count("");

      select("");

      agree(false);
    } catch (e) {
      set(undefined);

      say(
        e instanceof Error

          ? e.message

          : "Please reload."
      );
    } finally {
      lock(false);
    }
  }

  const adjustment =
    (data?.price ?? 0) -

    (data?.lines ?? []).reduce(
      (n, l) =>
        n + l.price,

      0
    );

  return (
    <section className="mx-auto max-w-3xl space-y-4 px-6 pb-10 text-white">
      <h2 className="text-2xl font-semibold">
        Project pricing
      </h2>

      <p>
        Pricing uses your latest saved
        version. Refresh after changes.
        Requesting a quote does not start
        a build or take payment.
      </p>

      <button
        disabled={busy}

        className="text-cyan-200 underline"

        onClick={() =>
          load()
        }
      >
        Check latest version and pricing
      </button>

      <p role="status">
        {busy ? "Checking…" : error}
      </p>

      {data && (
        <fieldset
          disabled={busy}

          className="space-y-4 rounded-xl bg-slate-900 p-5"
        >
          <h3>
            Brief version {data.version}
          </h3>

          {data.status === "new" && (
            <>
              {data.summary && (
                <form
                  className="space-y-4"

                  onSubmit={e => {
                    e.preventDefault();

                    if (confirmed) {
                      void load(true);
                    }
                  }}
                >
                  <p className="text-cyan-200">
                    Standard package
                    {" · "}

                    {data.summary}
                  </p>

                  {website && (
                    <>
                      <label className="block">
                        Total pages, including
                        the homepage

                        <input
                          type="number"

                          min={1}

                          max={data.maxPages}

                          required

                          value={pages}

                          className="block rounded bg-slate-800 p-2"

                          onChange={e => {
                            count(
                              e.target.value
                            );

                            agree(false);
                          }}
                        />
                      </label>

                      <select
                        required

                        aria-label="Domain"

                        value={domain}

                        className="rounded bg-slate-800 p-2"

                        onChange={e => {
                          select(
                            e.target.value
                          );

                          agree(false);
                        }}
                      >
                        <option value="">
                          Choose a domain option
                        </option>

                        <option value="existing">
                          Use my existing domain
                        </option>

                        <option value="subdomain">
                          StockAI-Pro subdomain
                        </option>
                      </select>
                    </>
                  )}

                  <label className="block">
                    <input
                      required

                      type="checkbox"

                      checked={confirmed}

                      onChange={e =>
                        agree(
                          e.target.checked
                        )
                      }
                    />

                    {" "}

                    This package covers my
                    full request. I need no
                    additional features or
                    integrations.
                  </label>

                  <button
                    disabled={!confirmed}

                    className="rounded bg-cyan-300 p-3 text-black disabled:opacity-50"
                  >
                    Request standard pricing
                  </button>
                </form>
              )}

              <p>
                For additional requirements
                or uncertain costs, request
                an individual assessment.
              </p>

              <button
                className="text-cyan-200 underline"

                onClick={() =>
                  load(false)
                }
              >
                Request individual assessment
              </button>
            </>
          )}

          {data.status ===
            "checking" && (
              <p>
                Awaiting pricing review.
                Use the button above to
                check again.
              </p>
            )}

          {data.status ===
            "pending" && (
              <p>
                Awaiting owner approval.
              </p>
            )}

          {data.status ===
            "rejected" && (
              <p>
                Quote declined.
                Contact support to
                discuss changes.
              </p>
            )}

          {data.lines &&

            data.price !== undefined &&

            data.monthly !== undefined && (
              <>
                <p>
                  {data.packageText}
                </p>

                <p>
                  Once-off items
                </p>

                {data.lines.map(
                  (line, i) => (
                    <p key={i}>
                      {line.label}

                      {" · "}

                      {zar(line.price)}
                    </p>
                  )
                )}

                {adjustment !== 0 && (
                  <p>
                    Owner adjustment
                    {" · "}

                    {zar(adjustment)}
                  </p>
                )}

                <p className="font-semibold">
                  Once-off total
                  {" · "}

                  {zar(data.price)}
                </p>

                <p className="font-semibold">
                  Monthly total
                  {" · "}

                  {zar(data.monthly)}
                </p>

                {website && (
                  <p>
                    Four initial revisions
                    included. Post-launch
                    changes cost{" "}

                    {zar(2500)}

                    {" "}per page.
                  </p>
                )}
              </>
            )}

          {data.lines && (
            <Acceptance
              key={data.id}

              user={user}

              id={data.id}
            />
          )}

          <p>
            New domain registration
            is unavailable.
          </p>
        </fieldset>
      )}
    </section>
  );
}

export default function BriefTemplate({
  children
}: {
  children: React.ReactNode;
}) {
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

    setUser(null);
  }, []);

  return (
    <>
      {children}

      {user && (
        <Estimate
          key={user.uid}

          user={user}
        />
      )}
    </>
  );
}
