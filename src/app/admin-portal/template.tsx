"use client";

import Link from "next/link";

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

type Item = {
  id: string;

  version: number;

  kind: string;

  detail: string;

  at: number;

  base: number;

  monthly: number;
};

const money = (n: number) =>
  "R" + (n / 100).toFixed(2);

function Queue({
  user
}: {
  user: User;
}) {
  const [items, set] =
    useState<Item[]>([]);

  const [busy, lock] =
    useState(false);

  const [notice, say] =
    useState("");

  async function run(
    body?: object
  ) {
    if (busy) return;

    lock(true);
    say("");

    try {
      const headers = {
        Authorization:
          "Bearer " +
          await user.getIdToken(),

        "Content-Type":
          "application/json"
      };

      if (body) {
        const sent =
          await fetch(
            "/api/admin/rights",

            {
              method: "POST",

              headers,

              body:
                JSON.stringify(body)
            }
          );

        if (!sent.ok) {
          throw Error(
            (await sent.json()).error ||
            "Refresh the queue."
          );
        }
      }

      const res =
        await fetch(
          "/api/admin/rights",

          {
            headers,

            cache:
              "no-store"
          }
        );

      if (!res.ok) {
        throw Error(
          "Owner access required."
        );
      }

      const data =
        await res.json();

      set(data.items);

      say(
        data.items.length

          ? "Up to 25 pending requests."

          : "No pending requests."
      );
    } catch (e) {
      set([]);

      say(
        e instanceof Error

          ? e.message

          : "Refresh the queue."
      );
    } finally {
      lock(false);
    }
  }

  return (
    <details
      className="mx-auto max-w-6xl p-6 text-white"

      onToggle={e => {
        if (e.currentTarget.open) {
          void run();
        }
      }}
    >
      <summary className="cursor-pointer text-cyan-200">
        IP and exclusivity review
      </summary>

      <button
        className="my-3 underline"

        disabled={busy}

        onClick={() => run()}
      >
        Refresh requests
      </button>

      <p role="status">
        {busy
          ? "Checking…"
          : notice}
      </p>

      {items.map(
        item => (
          <Decision
            key={item.id}

            item={item}

            busy={busy}

            run={run}
          />
        )
      )}
    </details>
  );
}

function Decision({
  item,
  busy,
  run
}: {
  item: Item;

  busy: boolean;

  run: (b: object) => Promise<void>;
}) {
  const [fee, set] =
    useState("0");

  const [reason, say] =
    useState("");

  const cents =
    Math.round(
      Number(fee) * 100
    );

  const sum =
    item.base + cents;

  const valid =
    /^\d{1,10}(\.\d{1,2})?$/.test(
      fee
    ) &&

    Number.isSafeInteger(sum);

  function decide(
    state: "approved" | "rejected"
  ) {
    if (
      !window.confirm(
        state === "approved"

          ? "Approve the final total of " +
            money(sum) +
            "?"

          : "Decline this request and send the reason to the customer portal?"
      )
    ) {
      return;
    }

    void run({
      id: item.id,

      at: item.at,

      state,

      reason,

      fee:
        state === "approved"
          ? cents
          : 0,

      confirmTotal: sum
    });
  }

  return (
    <fieldset
      disabled={busy}

      className="my-4 space-y-3 rounded-xl bg-slate-900 p-4 break-words"
    >
      <h3>
        {item.kind}

        {" · Brief v"}

        {item.version}

        {" · "}

        {new Date(
          item.at
        ).toLocaleString()}
      </h3>

      <p>
        {item.id}
      </p>

      <p className="whitespace-pre-wrap">
        {item.detail}
      </p>

      <p>
        Base {money(item.base)}

        {" · Monthly "}

        {money(item.monthly)}

        {" · Shared learning excluded"}
      </p>

      <label>
        Additional once-off fee in rand

        <input
          className="block bg-slate-800 p-2"

          inputMode="decimal"

          value={fee}

          onChange={e =>
            set(e.target.value)
          }
        />
      </label>

      <p>
        Final once-off total
        {" · "}

        {valid
          ? money(sum)
          : "Check amount"}
      </p>

      <textarea
        className="w-full rounded bg-slate-800 p-3"

        maxLength={800}

        value={reason}

        placeholder="Customer-visible explanation and any agreed scope limits"

        onChange={e =>
          say(e.target.value)
        }
      />

      <button
        disabled={
          !valid ||
          !reason.trim()
        }

        className="mr-5 text-cyan-200 disabled:opacity-40"

        onClick={() =>
          decide("approved")
        }
      >
        Approve
      </button>

      <button
        disabled={!reason.trim()}

        className="text-rose-200 disabled:opacity-40"

        onClick={() =>
          decide("rejected")
        }
      >
        Decline
      </button>
    </fieldset>
  );
}

export default function AdminTemplate({
  children
}: {
  children: React.ReactNode;
}) {
  const [user, set] =
    useState<User | null>(null);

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

  return (
    <>
      <nav
        aria-label="Catalogue management"

        className="mx-auto flex max-w-6xl flex-wrap gap-5 px-6 py-2 text-cyan-200 underline"
      >
        <Link href="/admin-portal/products">
          Manage software and pricing →
        </Link>

        <Link href="/admin-portal/guard">
          Build restrictions →
        </Link>

        <Link href="/admin-portal/library">
          Component library →
        </Link>

        <Link href="/admin-portal/ai-usage">
          AI usage and costs →
        </Link>
      </nav>

      {user && (
        <Queue
          key={user.uid}
          user={user}
        />
      )}

      {children}
    </>
  );
}
