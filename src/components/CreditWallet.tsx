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

type Wallet = {
  mode: string;

  enabled: boolean;

  legacy: boolean;

  packs: number[];

  available: number;

  held: number;

  used: number;

  pending: {
    ref: string;

    amount: number;
  }[];

  history: {
    at: number;

    action: string;

    delta: number;

    charge: number;
  }[];
};

const rand = (
  c: number
) =>
  "R" +
  (c / 100).toFixed(2);

export default function CreditWallet() {
  const [
    user,
    set
  ] = useState<User | null>(null);

  useEffect(() => {
    const auth =
      clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,
        set
      );
    }
  }, []);

  return user
    ? (
        <Panel
          key={user.uid}
          user={user}
        />
      )
    : null;
}

function Panel({
  user
}: {
  user: User;
}) {
  const [
    data,
    set
  ] = useState<Wallet>();

  const [
    busy,
    lock
  ] = useState(false);

  const [
    message,
    say
  ] = useState("");

  async function run(
    body?: object
  ) {
    if (busy) return;

    lock(true);

    say("");

    try {
      const res = await fetch(
        "/api/portal/credits",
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

      const result =
        await res.json();

      if (!res.ok) {
        throw Error(
          result.error ||
          "Wallet unavailable."
        );
      }

      if (result.url) {
        window.location.assign(
          result.url
        );
      } else if (result.paid) {
        window.location.reload();
      } else {
        set(result);
      }
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Refresh and retry."
      );
    } finally {
      lock(false);
    }
  }

  return (
    <details
      className="mx-auto max-w-6xl px-6 py-3 text-white print:hidden"
      onToggle={e => {
        if (
          e.currentTarget.open &&
          !data
        ) {
          void run();
        }
      }}
    >
      <summary className="cursor-pointer text-cyan-200">
        AI credit wallet
      </summary>

      <fieldset
        disabled={busy}
        className="mt-3 space-y-3 rounded-xl bg-slate-950 p-4"
      >
        {data && (
          data.legacy ? (
            <p>
              Support needs to reconcile
              your previous balance.
            </p>
          ) : (
            <>
              <p>
                {data.mode === "test"
                  ? "TEST · No real money"
                  : "Live wallet"}

                {" · 100 credits = R1"}
              </p>

              <p>
                Available{" "}
                {rand(data.available)}

                {" · Reserved "}

                {rand(data.held)}

                {" · Used "}

                {rand(data.used)}
              </p>

              <p>
                The 10% markup applies
                to AI usage. Top-ups add
                their full value.
              </p>

              {data.enabled ? (
                <>
                  <p>
                    After checkout,
                    return here and verify
                    your payment.
                  </p>

                  {data.pending.map(
                    p => (
                      <button
                        key={p.ref}
                        className="block text-cyan-200"
                        onClick={() =>
                          run({
                            action:
                              "verify",

                            ref: p.ref
                          })
                        }
                      >
                        Verify{" "}
                        {rand(p.amount)}

                        {" · "}

                        {p.ref.slice(-8)}
                      </button>
                    )
                  )}

                  <div className="flex flex-wrap gap-3">
                    {data.packs.map(
                      amount => (
                        <button
                          key={amount}
                          className="rounded bg-cyan-300 px-3 py-2 text-black"
                          onClick={() =>
                            run({
                              action:
                                "start",

                              amount
                            })
                          }
                        >
                          Add{" "}
                          {rand(amount)}
                        </button>
                      )
                    )}
                  </div>
                </>
              ) : (
                <p>
                  Credit purchases are
                  currently disabled.
                </p>
              )}

              {data.history.map(
                (h, i) => (
                  <p key={i}>
                    {new Date(
                      h.at
                    ).toLocaleString(
                      "en-ZA"
                    )}

                    {" · "}

                    {h.action}

                    {" · Available change "}

                    {rand(h.delta)}

                    {h.action === "settle" &&
                      " · Charged " +
                        rand(h.charge)}
                  </p>
                )
              )}
            </>
          )
        )}

        <button
          className="underline"
          onClick={() => run()}
        >
          Refresh wallet
        </button>
      </fieldset>

      <p role="status">
        {busy
          ? "Checking…"
          : message}
      </p>
    </details>
  );
}
