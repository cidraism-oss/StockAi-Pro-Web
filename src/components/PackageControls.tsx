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

type Item = {
  id: string;

  name: string;

  mode?: string;
};

type Data = {
  adjustment?: number;

  version?: number;

  projects?: Item[];

  products?: Item[];

  example?: {
    cost: number;
    price: number;
  };
};

async function call(
  user: User,
  admin: boolean,
  body?: object
) {
  const res = await fetch(
    admin
      ? "/api/admin/pricing"
      : "/api/portal/packages",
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

  const data =
    await res.json();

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
  const [
    user,
    setUser
  ] = useState<User | null>(null);

  useEffect(() => {
    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,
        setUser
      );
    }
  }, []);

  return user
    ? (
        <Panel
          key={user.uid}
          user={user}
          admin={admin}
        />
      )
    : null;
}

function Panel({
  user,
  admin
}: {
  user: User;
  admin: boolean;
}) {
  const [data, set] =
    useState<Data>();

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  const [value, change] =
    useState(0);

  async function load() {
    lock(true);

    try {
      const result =
        await call(
          user,
          admin
        );

      set(result);

      change(
        result.adjustment ?? 0
      );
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

  const field =
    "block w-full bg-slate-800 rounded p-2 my-2";

  return (
    <details
      className="mx-auto max-w-6xl px-6 py-3 text-white print:hidden"
      onToggle={e => {
        if (
          e.currentTarget.open &&
          !data &&
          !busy
        ) {
          void load();
        }
      }}
    >
      <summary className="cursor-pointer text-cyan-200">
        {admin
          ? "Adjust pricing for extra work"
          : "Expand my package"}
      </summary>

      {data && (
        <form
          className="mt-3 max-w-xl"
          onSubmit={async e => {
            e.preventDefault();

            if (busy) return;

            const form = new FormData(
              e.currentTarget
            );

            lock(true);
            say("");

            try {
              const result =
                await call(
                  user,

                  admin,

                  admin
                    ? {
                        action:
                          "adjust",

                        version:
                          data.version,

                        adjustment:
                          value,

                        note:
                          form.get("note")
                      }
                    : Object.fromEntries(
                        form
                      )
                );

              if (admin) {
                window.location.reload();
              } else {
                say(result.message);
              }
            } catch (error) {
              say(
                error instanceof Error
                  ? error.message
                  : "Refresh and retry."
              );
            } finally {
              lock(false);
            }
          }}
        >
          <fieldset disabled={busy}>
            {admin ? (
              <>
                <p>
                  Base rates stay fixed.
                  New quotes adjust extra pages,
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
                        Number(
                          e.target.value
                        )
                      )
                    }
                  />
                </label>

                <p>
                  {value}% adjustment · R100
                  of extra work becomes R
                  {100 + value}
                </p>

                <input
                  className={field}
                  name="note"
                  required
                  maxLength={800}
                  placeholder="Reason for change"
                />
              </>
            ) : (
              <>
                <p>
                  AI and voice are standard.
                  Request a quote before changing
                  your subscription.
                </p>

                {data.example && (
                  <p>
                    AI usage example · R
                    {data.example.cost / 100}
                    {" "}of OpenAI usage costs R
                    {data.example.price / 100}
                    {" "}with the 10% markup.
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
                      p => (
                        <option
                          key={p.id}
                          value={p.id}
                          disabled={
                            p.mode ===
                            "unconfirmed"
                          }
                        >
                          {p.name}
                          {" · "}
                          {p.mode}
                          {" · "}
                          {p.id}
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
                      p => (
                        <option
                          key={p.id}
                          value={p.id}
                        >
                          {p.name}
                        </option>
                      )
                    )}
                  </select>
                </label>

                {!data.projects?.length && (
                  <p>
                    No linked builds yet.
                  </p>
                )}

                {!data.products?.length && (
                  <p>
                    No software available yet.
                  </p>
                )}
              </>
            )}

            <button className="rounded bg-cyan-300 text-black px-4 py-2">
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
    </details>
  );
}
