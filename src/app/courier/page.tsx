"use client";

import {
  useState
} from "react";

export default function Courier() {
  const [status, set] =
    useState("");

  async function confirm() {
    set("Confirming…");

    try {
      const r = await fetch(
        "/api/courier",

        {
          method:
            "POST",

          headers: {
            "Content-Type":
              "application/json"
          },

          body: JSON.stringify({
            token:
              location.hash.slice(1)
          })
        }
      );

      if (
        !r.ok ||
        !(await r.json()).ok
      ) {
        throw Error();
      }

      history.replaceState(
        null,
        "",
        location.pathname
      );

      set(
        "Receipt confirmed. The seller can now see your acknowledgement."
      );
    } catch {
      set(
        "Unable to confirm. Retry or contact the seller."
      );
    }
  }

  return (
    <main className="mx-auto max-w-xl rounded-xl bg-slate-950 p-8 text-white">
      <h1>
        Courier delivery request
      </h1>

      <p>
        This acknowledges the emailed
        instructions. Collection and delivery
        are separate steps.
      </p>

      <button
        className="my-4 rounded bg-cyan-200 p-3 text-black"
        disabled={
          status.startsWith("Receipt") ||
          status === "Confirming…"
        }
        onClick={confirm}
      >
        Confirm receipt
      </button>

      <p role="status">
        {status}
      </p>
    </main>
  );
}
