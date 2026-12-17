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

  async function load(
    post: boolean
  ) {
    if (busy) return;

    lock(true);

    say("");

    try {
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

      set(result);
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

  return (
    <section className="mx-auto max-w-3xl space-y-4 px-6 pb-10 text-white">
      <h2 className="text-2xl font-semibold">
        Project pricing
      </h2>

      <p>
        Pricing uses the latest saved
        scope, even if you are viewing
        an older version. Refresh after
        saving. A request does not start
        development or take payment.
      </p>

      <button
        disabled={busy}

        className="text-cyan-200 underline"

        onClick={() =>
          load(false)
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
        <article className="space-y-3 rounded-xl bg-slate-900 p-5">
          <h3 className="font-semibold">
            Brief version{" "}
            {data.version}
          </h3>

          {data.status ===
            "checking" && (
              <p>
                Scope and provider costs
                need verification.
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

          {[
            "new",

            "checking"
          ].includes(
            data.status
          ) && (
            <button
              disabled={busy}

              className="rounded bg-cyan-300 px-4 py-2 text-black"

              onClick={() =>
                load(true)
              }
            >
              {
                data.status === "new"

                  ? "Request pricing"

                  : "Recheck verified rates"
              }
            </button>
          )}

          {data.lines &&

            data.price !== undefined &&

            data.monthly !== undefined && (
              <>
                <p>
                  Once-off items
                </p>

                {data.lines.map(
                  (
                    line,
                    i
                  ) => (
                    <p key={i}>
                      {line.label}

                      {" · "}

                      {
                        zar(
                          line.price
                        )
                      }
                    </p>
                  )
                )}

                {data.price !==
                  data.lines.reduce(
                    (
                      n,
                      l
                    ) =>
                      n + l.price,

                    0
                  ) && (
                    <p>
                      Owner adjustment
                      {" · "}

                      {
                        zar(
                          data.price -

                          data.lines.reduce(
                            (
                              n,
                              l
                            ) =>
                              n + l.price,

                            0
                          )
                        )
                      }
                    </p>
                  )}

                <p className="font-semibold">
                  Once-off total
                  {" · "}

                  {
                    zar(data.price)
                  }
                </p>

                <p className="font-semibold">
                  Monthly total
                  {" · "}

                  {
                    zar(data.monthly)
                  }
                </p>

                {data.engine ===
                  "website" && (
                    <p>
                      Four initial revisions
                      included. Post-launch
                      page changes cost{" "}

                      {zar(2500)}

                      {" "}per page.
                    </p>
                  )}

                <p>
                  New domain registration
                  is unavailable.
                </p>
              </>
            )}
        </article>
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
