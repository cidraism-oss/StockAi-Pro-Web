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
  (
    n / 100
  ).toLocaleString(
    "en-ZA",

    {
      style: "currency",

      currency: "ZAR"
    }
  );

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
    (
      data?.price ?? 0
    ) -

    (
      data?.lines ?? []
    ).reduce(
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
        Requesting a quote does not
        start a build or take payment.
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
        {
          busy

            ? "Checking…"

            : error
        }
      </p>

      {data && (
        <fieldset
          disabled={busy}

          className="space-y-4 rounded-xl bg-slate-900 p-5"
        >
          <h3>
            Brief version{" "}
            {data.version}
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

                          max={
                            data.maxPages
                          }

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
