"use client";

import {
  useState,
  useEffect
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

type Row = {
  id: string;
  host: string;
  status: string;
};

const labels: Record<string, string> = {
  awaiting_details:
    "Complete your registration",

  submitting:
    "Submitted for processing. Contact support if this persists.",

  registered:
    "Registered. Check your website for DNS and hosting status.",

  pending:
    "Registrar confirmation pending",

  review:
    "Contact support to check the registration. Do not pay again.",
};

export default function DomainRegistration() {
  const [user, set] =
    useState<User | null>(null);

  useEffect(() => {
    const auth = clientAuth();

    if (auth)
      return onAuthStateChanged(
        auth,
        set
      );
  }, []);

  return user ? (
    <Panel
      key={user.uid}
      user={user}
    />
  ) : null;
}

function Panel({
  user
}: {
  user: User;
}) {
  const [rows, list] =
    useState<Row[]>([]);

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  async function run(
    row?: Row,
    form?: FormData
  ) {
    lock(true);

    say("");

    try {
      const token =
        await user.getIdToken();

      if (
        clientAuth()?.currentUser?.uid !==
        user.uid
      ) {
        throw Error(
          "Sign in again."
        );
      }

      const res = await fetch(
        "/api/portal/domain-registration",
        {
          method:
            row ? "POST" : "GET",

          cache: "no-store",

          headers: {
            Authorization:
              "Bearer " + token,

            "Content-Type":
              "application/json",
          },

          body:
            row && form
              ? JSON.stringify({
                  id: row.id,

                  host: row.host,

                  consent:
                    form.has("consent"),

                  contact:
                    Object.fromEntries(form),
                })
              : undefined,
        }
      );

      const data = await res.json();

      if (!res.ok)
        throw Error(data.error);

      if (!row) {
        list(data.rows);
      } else {
        list((old) =>
          old.map((r) =>
            r.id === row.id
              ? {
                  ...r,
                  status: data.status,
                }
              : r
          )
        );
      }

    } catch (e) {
      say(String(e));

    } finally {
      lock(false);
    }
  }

  useEffect(() => {
    void run();
  }, []);

  useEffect(() => {
    if (
      rows.length &&
      location.hash ===
        "#domain-registration"
    ) {
      document
        .getElementById(
          "domain-registration"
        )
        ?.scrollIntoView();
    }
  }, [rows.length]);

  if (
    !rows.length &&
    !message
  ) {
    return null;
  }

  return (
    <section
      id="domain-registration"

      className="
        space-y-4
        rounded-xl
        border
        border-slate-700
        bg-slate-950
        p-5
        text-white
      "
    >
      <h2>
        Domain registration
      </h2>

      <button
        disabled={busy}

        className="text-cyan-200"

        onClick={() => run()}
      >
        Refresh registration status
      </button>

      <p role="status">
        {message}
      </p>

      {rows.map((r) => (
        <article key={r.id}>
          <h3>
            {r.host}
          </h3>

          <p>
            {labels[r.status]}
          </p>

          {r.status ===
            "awaiting_details" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();

                if (
                  window.confirm(
                    "Register " +

                    r.host +

                    " for one year using these details?"
                  )
                ) {
                  void run(
                    r,

                    new FormData(
                      e.currentTarget
                    )
                  );
                }
              }}
            >
              <fieldset
                disabled={busy}

                className="
                  grid
                  gap-3
                  sm:grid-cols-2
                "
              >
                {Object.entries({
                  name:
                    "Legal name",

                  email:
                    "Registrant email",

                  phone:
                    "Phone (+27.821234567)",

                  address:
                    "Street address",

                  city:
                    "City",

                  province:
                    "Province or region",

                  country:
                    "Two-letter country code",

                  postal:
                    "Postal code",
                }).map(([k, label]) => (
                  <label key={k}>
                    {label}

                    <input
                      name={k}

                      className="
                        block
                        w-full
                        rounded
                        bg-slate-800
                        p-2
                      "

                      type={
                        k === "email"
                          ? "email"
                          : "text"
                      }

                      required

                      maxLength={
                        k === "country"
                          ? 2
                          : 120
                      }

                      defaultValue={
                        k === "email"
                          ? (user.email ?? "")
                          : ""
                      }
                    />
                  </label>
                ))}

                <label>
                  <input
                    name="consent"
                    type="checkbox"
                    required
                  />{" "}

                  I confirm these details and
                  authorise StockAI-Pro to send
                  them to Domains.co.za to
                  register {r.host}.
                </label>

                <button
                  className="
                    rounded
                    bg-cyan-200
                    p-2
                    text-black
                  "
                >
                  Submit paid registration
                </button>
              </fieldset>
            </form>
          )}
        </article>
      ))}
    </section>
  );
}
