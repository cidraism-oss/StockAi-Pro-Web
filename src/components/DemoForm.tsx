"use client";

import {
  useState,
  type FormEvent
} from "react";

export default function DemoForm({
  id,
  name
}: {
  id: string;
  name: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function start(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    if (busy) return;

    const form = new FormData(e.currentTarget);

    setBusy(true);
    setError("");

    try {
      const res = await fetch(
        "/api/demo/initialize",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            appId: id,
            fullName: form.get("fullName"),
            email: form.get("email"),
            company: form.get("company"),
            consent: form.has("consent")
          })
        }
      );

      const data = await res.json();

      if (!res.ok) {
        setError(
          data.error || "Demo unavailable."
        );

        setBusy(false);
        return;
      }

      window.location.assign(data.claimUrl);
    } catch {
      setError("Connection failed. Try again.");
      setBusy(false);
    }
  }

  const css =
    "mt-2 block w-full rounded-lg border border-white/20 bg-slate-950 p-3";

  return (
    <form
      onSubmit={start}
      className="space-y-5"
    >
      <h1 className="text-3xl font-bold">
        {name} · 30-minute demo
      </h1>

      <p>
        Time starts on registration and continues
        after you leave. Resume with the same email,
        browser and network. One trial per product
        per email and network.
      </p>

      <label className="block">
        Full name

        <input
          className={css}
          name="fullName"
          maxLength={100}
          required
        />
      </label>

      <label className="block">
        Email

        <input
          className={css}
          name="email"
          type="email"
          maxLength={254}
          required
        />
      </label>

      <label className="block">
        Company (optional)

        <input
          className={css}
          name="company"
          maxLength={120}
        />
      </label>

      <label className="block">
        <input
          type="checkbox"
          name="consent"
          required
        />

        {" "}I agree to storing my details, a browser
        cookie and a coded network identifier to
        manage trial access.
      </label>

      {error && (
        <p
          role="alert"
          className="text-amber-200"
        >
          {error}
        </p>
      )}

      <button
        disabled={busy}
        className="rounded-xl bg-cyan-200 px-5 py-3 font-bold text-slate-950"
      >
        {busy
          ? "Checking…"
          : "Start or resume demo"}
      </button>
    </form>
  );
}
