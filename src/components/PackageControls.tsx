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

import {
  ceiling,
  type Pricing
} from "@/lib/chatPricing";

type Item = {
  id: string;
  name: string;
  mode?: string;
};

type Change = Pricing & {
  reason: string;
  at: number;
};

const field =
  "block w-full bg-slate-800 rounded p-2 my-2";

const button =
  "rounded bg-cyan-300 text-black px-4 py-2";

const pricing =
  "/api/portal/ai-pricing";

async function call(
  user: User,
  url: string,
  body?: object
) {
  const res = await fetch(url, {
    method: body ? "POST" : "GET",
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
  });

  const data = await res.json();

  if (!res.ok) {
    throw Error(
      data.error ||
      "Access unavailable."
    );
  }

  return data;
}

export default function PackageControls({
  admin = false
}: {
  admin?: boolean;
}) {
  const [user, set] =
    useState<User | null>(null);

  useEffect(() => {
    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,
        set
      );
    }
  }, []);

  return user ? (
    <div
      key={user.uid}
      className="mx-auto max-w-6xl px-6 text-white print:hidden"
    >
      <Panel
        user={user}
        admin={admin}
      />

      {admin && (
        <Panel
          user={user}
          admin
          chat
        />
      )}
    </div>
  ) : null;
}

function Panel({
  user,
  admin,
  chat = false
}: {
  user: User;
  admin: boolean;
  chat?: boolean;
}) {
  const [data, set] = useState<{
    version?: number;
    projects?: Item[];
    products?: Item[];
    history?: Change[];
    available?: boolean;
  }>();

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  const [value, change] =
    useState(0);

  const [p, update] =
    useState<Pricing>();

  const url = chat
    ? pricing
    : admin
      ? "/api/admin/pricing"
      : "/api/portal/packages";

  async function load() {
    lock(true);
    say("");

    try {
      const result =
        await call(user, url);

      set(result);

      change(
        result.adjustment ?? 0
      );

      if (chat) {
        update(result.settings);
      }

      if (!admin) {
        change(
          result.example.markup / 100
        );
      }
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Unable to load."
      );
    } finally {
      lock(false);
    }
  }

  return (
    <details
      className="py-3"

      onToggle={e => {
        if (
          e.currentTarget.open &&
          !busy
        ) {
          void load();
        }
      }}
    >
      <summary className="cursor-pointer text-cyan-200">
        {chat
          ? "AI conversation pricing"
          : admin
            ? "Adjust pricing for extra work"
            : "Expand my package"}
      </summary>

      {data && (
        <form
          className="mt-3 max-w-xl"

          onSubmit={async e => {
            e.preventDefault();

            if (busy) return;

            const form =
              new FormData(e.currentTarget);

            lock(true);
            say("");

            try {
              const result =
                await call(
                  user,

                  url,

                  chat
                    ? {
                        ...p,
                        reason: form.get("note")
                      }

                    : admin
                      ? {
                          action: "adjust",

                          version:
                            data.version,

                          adjustment:
                            value,

                          note:
                            form.get("note")
                        }

                      : Object.fromEntries(form)
                );

              if (admin) {
                window.location.reload();
              } else {
                say(result.message);
              }
            } catch (err) {
              say(
                err instanceof Error
                  ? err.message
                  : "Refresh and retry."
              );
            } finally {
              lock(false);
            }
          }}
        >
          <fieldset
            disabled={busy}
            className="space-y-3"
          >
            {chat && p ? (
              <>
                <p>
                  OpenAI for project questions
                  {" · "}
                  {data.available
                    ? "Available"
                    : "Offline"}
                </p>

                <label>
                  <input
                    type="checkbox"

                    checked={p.enabled}

                    onChange={e =>
                      update({
                        ...p,
                        enabled:
                          e.target.checked
                      })
                    }
                  />

                  {" "}Allow paid answers
                </label>

                {([
                  [
                    "markup",
                    "Markup (%)",
                    0,
                    100
                  ],

                  [
                    "provider",
                    "Provider estimate limit (cents)",
                    1,
                    100000
                  ],

                  [
                    "customer",
                    "Customer safety limit (credits)",
                    1,
                    200000
                  ],

                  [
                    "tokens",
                    "Maximum output tokens",
                    64,
                    2048
                  ]
                ] as const).map(
                  ([key, label, min, max]) => (
                    <label
                      className="block"
                      key={key}
                    >
                      {label}

                      <input
                        className={field}

                        type="number"

                        min={min}

                        max={max}

                        required

                        value={
                          Number.isNaN(p[key])
                            ? ""
                            : p[key]
                        }

                        onChange={e =>
                          update({
                            ...p,

                            [key]:
                              e.target.valueAsNumber
                          })
                        }
                      />
                    </label>
                  )
                )}

                <p>
                  Maximum reservation
                  {" "}
                  {ceiling(
                    p.provider,
                    p.markup
                  )}
                  {" "}credits.
                  The customer limit must
                  cover this amount.
                </p>
              </>
            ) : admin ? (
              <>
                <p>
                  Base rates stay fixed.
                  Adjust extra pages,
                  modules and custom work.
                </p>

                <label>
                  Lenient −20% · Standard 0% · Strict +20%

                  <input
                    className="block w-full my-3"

                    type="range"

                    min="-20"

                    max="20"

                    value={value}

                    onChange={e =>
                      change(
                        Number(e.target.value)
                      )
                    }
                  />
                </label>

                <p>
                  {value}% adjustment
                  {" · "}
                  R100 becomes R{100 + value}
                </p>
              </>
            ) : (
              <>
                <p>
                  AI and voice are standard.
                  Request a quote before
                  changing your subscription.
                </p>

                {!message && !busy && (
                  <p>
                    Example across multiple
                    conversations · R100 of
                    billable usage plus {value}%
                    costs R{100 + value}.
                  </p>
                )}

                <label>
                  Existing build

                  <select
                    name="project"
                    required
                    className={field}
                  >
                    <option value="">
                      Choose your build
                    </option>

                    {data.projects?.map(
                      x => (
                        <option
                          key={x.id}

                          value={x.id}

                          disabled={
                            x.mode === "unconfirmed"
                          }
                        >
                          {x.name}
                          {" · "}
                          {x.mode}
                          {" · "}
                          {x.id}
                        </option>
                      )
                    )}
                  </select>
                </label>

                <label>
                  Additional software

                  <select
                    name="product"
                    required
                    className={field}
                  >
                    <option value="">
                      Choose software
                    </option>

                    {data.products?.map(
                      x => (
                        <option
                          key={x.id}
                          value={x.id}
                        >
                          {x.name}
                        </option>
                      )
                    )}
                  </select>
                </label>

                {!data.projects?.length && (
                  <p>No linked builds yet.</p>
                )}

                {!data.products?.length && (
                  <p>No software available yet.</p>
                )}
              </>
            )}

            {admin && (
              <input
                className={field}

                name="note"

                required

                maxLength={
                  chat ? 500 : 800
                }

                placeholder="Reason for change"
              />
            )}

            <button className={button}>
              {admin
                ? "Save and reload pricing"
                : "Request upgrade quote"}
            </button>
          </fieldset>
        </form>
      )}

      <p role="status">
        {busy
          ? "Working…"
          : message}
      </p>

      {chat && data?.history?.map(
        h => (
          <p
            key={h.version}
            className="mt-3 break-words"
          >
            {new Date(
              h.at
            ).toLocaleString("en-ZA")}

            {" · v"}
            {h.version}

            {" · "}
            {h.enabled ? "On" : "Off"}

            {" · "}
            {h.markup}%

            {" · "}
            {h.provider}c

            {" · "}
            {h.customer} credits

            {" · "}
            {h.tokens} tokens

            {" · "}
            {h.reason}
          </p>
        )
      )}
    </details>
  );
}
