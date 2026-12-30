"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent
} from "react";

import { useParams } from "next/navigation";

const field =
  "mt-1 block w-full rounded-xl border border-white/20 bg-slate-900 p-3";

export default function Page() {
  const { release } = useParams<{
    release: string;
  }>();

  return (
    <Enquiry
      key={release}
      release={release}
    />
  );
}

function Enquiry({
  release
}: {
  release: string;
}) {
  const [site, setSite] = useState<{
    host: string;
    allowed: string[];
  }>();

  const [status, setStatus] = useState(
    "Checking availability…"
  );

  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState("");

  const ticket = useRef("");

  /* ========================================
     CHECK WEBSITE AVAILABILITY
     ======================================== */

  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      const res = await fetch(
        "/api/website-enquiries?release=" +
          encodeURIComponent(release),
        {
          cache: "no-store",
          signal: controller.signal
        }
      );

      const data = await res.json();

      if (!res.ok || !data.allowed?.length) {
        throw Error();
      }

      if (!controller.signal.aborted) {
        setSite(data);
        setStatus("");
      }
    }

    load().catch(() => {
      if (!controller.signal.aborted) {
        setStatus(
          "Enquiries are unavailable. Please try again later."
        );
      }
    });

    return () => controller.abort();
  }, [release]);

  /* ========================================
     SUBMIT VISITOR REQUEST
     ======================================== */

  async function submit(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    if (busy || receipt) return;

    const form = new FormData(e.currentTarget);

    setBusy(true);
    setStatus("Submitting…");

    try {
      ticket.current ||= crypto.randomUUID();

      const res = await fetch(
        "/api/website-enquiries",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            release,
            ticket: ticket.current,
            kind: form.get("kind"),
            name: form.get("name"),
            contact: form.get("contact"),
            message: form.get("message"),
            consent: form.has("consent")
          })
        }
      );

      const data = await res.json();

      if (!res.ok) {
        return setStatus(
          data.error || "Please try again."
        );
      }

      setReceipt(
        data.reference.slice(0, 12)
      );

      setStatus(
        "Your enquiry is in the website owner’s inbox."
      );
    } catch {
      setStatus(
        "Submission unconfirmed. Retry with the same details."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="
        mx-auto
        my-12
        max-w-xl
        space-y-4
        rounded-3xl
        border
        border-cyan-300/20
        bg-slate-950/90
        p-6
        text-white
      "
    >
      <h1
        className="
          break-words
          text-2xl
          font-semibold
        "
      >
        Contact {site?.host}
      </h1>

      {site && !receipt && (
        <form onSubmit={submit}>
          <fieldset
            disabled={busy}
            className="space-y-4"
          >
            <label className="block">
              Request type

              <select
                name="kind"
                className={field}
              >
                {site.allowed.map(k => (
                  <option key={k}>
                    {k}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              Name

              <input
                className={field}
                name="name"
                required
                maxLength={100}
              />
            </label>

            <label className="block">
              Email or phone number
              {" "}
              (phone required for callbacks)

              <input
                className={field}
                name="contact"
                required
                maxLength={160}
              />
            </label>

            <label className="block">
              Message

              <textarea
                className={field}
                rows={5}
                name="message"
                required
                maxLength={1000}
              />
            </label>

            <label className="block">
              <input
                type="checkbox"
                required
                name="consent"
              />
              {" "}
              I agree to share these details with
              {" "}
              {site.host}
              {" "}
              so they can respond to my request.
            </label>

            <button
              className="
                rounded-xl
                bg-cyan-300
                px-5
                py-3
                font-semibold
                text-slate-950
              "
            >
              Send request
            </button>
          </fieldset>
        </form>
      )}

      <p role="status">
        {status}
      </p>

      {receipt && (
        <p>
          Reference · {receipt}
        </p>
      )}
    </section>
  );
}
