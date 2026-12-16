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
} from "../../lib/clientAuth";

import {
  useLanguage
} from "../../i18n/Language";

type Profile = {
  legalName: string;

  tradingName: string;

  industry: string;

  address: string;

  start: number;

  vat: string;
};

type Workspace = {
  version: number;

  profile: Profile | null;
};

const box =
  "mt-1 block w-full rounded-lg border border-slate-700 bg-slate-900 p-3";

export default function FinanceAI() {
  const [user, set] =
    useState<User | null>(null);

  const [status, tell] =
    useState("Checking sign-in…");

  useEffect(() => {
    const auth = clientAuth();

    if (!auth) {
      tell(
        "Firebase setup pending."
      );

      return;
    }

    return onAuthStateChanged(
      auth,

      u => {
        set(u);

        tell(
          u
            ? ""
            : "Sign in with your customer account."
        );
      }
    );
  }, []);

  return (
    <main
      className="
        mx-auto
        max-w-5xl
        space-y-6
        px-6
        py-10
        text-white
      "
    >
      <Link
        href="/customer-portal"
        className="text-cyan-200"
      >
        ← Customer portal
      </Link>

      <h1
        className="
          text-4xl
          font-semibold
        "
      >
        FinanceAI
      </h1>

      <p>
        Business workspace · South Africa · ZAR
      </p>

      {user ? (
        <Desk
          key={user.uid}
          user={user}
        />
      ) : (
        <p>
          {status}

          {" "}

          <Link href="/signin">
            Sign in
          </Link>
        </p>
      )}
    </main>
  );
}

function Desk({
  user
}: {
  user: User;
}) {
  const {
    locale
  } = useLanguage();

  const [mode, choose] =
    useState("test");

  const [data, show] =
    useState<Workspace>();

  const [busy, wait] =
    useState(false);

  const [message, tell] =
    useState("");

  const p = data?.profile;

  async function run(
    form?: HTMLFormElement
  ) {
    const fields = form
      ? Object.fromEntries(
          new FormData(form)
        )
      : {};

    if (!form) {
      show(undefined);
    }

    wait(true);

    tell("");

    try {
      const res = await fetch(
        "/api/financeai",

        {
          method: "POST",

          cache: "no-store",

          headers: {
            Authorization:
              "Bearer " +
              await user.getIdToken(),

            "Content-Type":
              "application/json"
          },

          body: JSON.stringify({
            ...fields,

            start: Number(
              fields.start
            ),

            mode,

            action: form
              ? "save"
              : "load",

            version: data?.version
          })
        }
      );

      const result = await res.json();

      if (!res.ok) {
        if (res.status === 403) {
          show(undefined);
        }

        throw Error(result.error);
      }

      show(result);

      tell(
        form
          ? "Business profile saved."
          : result.profile
            ? "Profile loaded."
            : "Set up your business."
      );
    } catch (e) {
      tell(
        e instanceof Error
          ? e.message
          : "Workspace unavailable."
      );
    } finally {
      wait(false);
    }
  }

  return (
    <section
      className="
        space-y-6
        rounded-2xl
        border
        border-cyan-900
        bg-slate-950/90
        p-6
      "
    >
      <fieldset
        disabled={busy}
        className="
          flex
          flex-wrap
          items-end
          gap-5
        "
      >
        <label>
          Environment

          <select
            value={mode}
            className={box}
            onChange={e => {
              choose(e.target.value);

              show(undefined);

              tell("");
            }}
          >
            <option value="test">
              Test workspace
            </option>

            <option value="live">
              Live workspace
            </option>
          </select>
        </label>

        <button
          className="
            rounded-lg
            bg-cyan-800
            px-5
            py-3
          "
          onClick={() => run()}
        >
          {data
            ? "Reload profile"
            : "Open workspace"}
        </button>
      </fieldset>

      <p role="status">
        {busy
          ? "Checking workspace…"
          : message}
      </p>

      {mode === "test" && (
        <p className="text-amber-200">
          Use fictional details in test mode.
        </p>
      )}

      {data && (
        <form
          key={data.version}
          onSubmit={e => {
            e.preventDefault();

            void run(
              e.currentTarget
            );
          }}
        >
          <fieldset
            disabled={busy}
            className="
              grid
              gap-5
              md:grid-cols-2
            "
          >
            <legend className="mb-4 text-xl">
              Business profile

              {" · Version "}

              {data.version}
            </legend>

            <label>
              Legal name

              <input
                name="legalName"
                defaultValue={
                  p?.legalName
                }
                className={box}
                maxLength={150}
                required
              />
            </label>

            <label>
              Trading name

              <input
                name="tradingName"
                defaultValue={
                  p?.tradingName
                }
                className={box}
                maxLength={150}
              />
            </label>

            <label>
              Industry

              <input
                name="industry"
                defaultValue={
                  p?.industry
                }
                className={box}
                maxLength={100}
                required
              />
            </label>

            <label>
              Business address

              <textarea
                name="address"
                defaultValue={
                  p?.address
                }
                className={box}
                maxLength={400}
              />
            </label>

            <label>
              Financial year starts

              <select
                name="start"
                defaultValue={
                  p?.start ?? ""
                }
                className={box}
                required
              >
                <option value="">
                  Choose month
                </option>

                {Array.from(
                  {
                    length: 12
                  },

                  (_, i) => (
                    <option
                      key={i}
                      value={i + 1}
                    >
                      {new Date(
                        2026,
                        i,
                        1
                      ).toLocaleString(
                        locale,

                        {
                          month: "long"
                        }
                      )}
                    </option>
                  )
                )}
              </select>
            </label>

            <label>
              VAT status

              <select
                name="vat"
                defaultValue={
                  p?.vat ?? "unknown"
                }
                className={box}
              >
                <option value="unknown">
                  Pending confirmation
                </option>

                <option value="registered">
                  Registered
                </option>

                <option value="unregistered">
                  Unregistered
                </option>
              </select>
            </label>

            <button
              className="
                rounded-lg
                bg-cyan-800
                px-5
                py-3
              "
            >
              Save business profile
            </button>
          </fieldset>
        </form>
      )}
    </section>
  );
}
