"use client";

import {
  useParams
} from "next/navigation";

import {
  useState,
  useEffect
} from "react";

/* ==========================================
   STOCKAI-PRO
   MERCHANT SHOP PAYMENT RETURN
   ========================================== */

export default function PaymentReturn() {
  const {
    release
  } = useParams<{
    release: string;
  }>();

  const [status, set] =
    useState("checking");

  const [attempt, retry] =
    useState(0);

  useEffect(() => {
    let active = true;

    const params = new URLSearchParams(
      location.search
    );

    const reference =
      params.get("reference") ||
      params.get("trxref");

    set("checking");

    fetch(
      "/api/shop/direct",

      {
        method:
          "POST",

        headers: {
          "Content-Type":
            "application/json"
        },

        body: JSON.stringify({
          action:
            "return",

          release,

          reference
        }),

        cache:
          "no-store"
      }
    )
      .then(
        async (r) =>
          r.ok &&
          (await r.json()).paid === true
      )
      .then(
        (ok) => {
          if (active) {
            set(
              ok
                ? "paid"
                : "unknown"
            );
          }
        }
      )
      .catch(
        () => {
          if (active) {
            set("unknown");
          }
        }
      );

    return () => {
      active = false;
    };
  }, [
    release,
    attempt
  ]);

  return (
    <main className="mx-auto max-w-xl space-y-5 rounded-xl bg-slate-950 p-8 text-white">
      <h1 className="text-2xl font-bold">
        Order payment
      </h1>

      <p role="status">
        {status === "paid"
          ? "Thank you for your order. Payment verified."
          : status === "checking"
            ? "Checking your payment…"
            : "Payment has not been confirmed here. Please check with the seller before paying again."}
      </p>

      {status === "unknown" && (
        <button
          className="block rounded bg-cyan-200 p-3 text-black"
          onClick={() =>
            retry((n) => n + 1)
          }
        >
          Check again
        </button>
      )}

      <a
        className="block text-cyan-200"
        href={
          "/shop/" +
          encodeURIComponent(release)
        }
      >
        Return to shop
      </a>
    </main>
  );
}
