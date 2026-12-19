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

  project: string;

  mode: string;

  protocol: number;

  lastContact: number | null;

  throttled: number | null;

  version: number;

  paused: boolean;

  issued: boolean;

  updated: number;
};

function Manager({
  user
}: {
  user: User;
}) {
  const [items, set] =
    useState<Item[]>([]);

  const [next, more] =
    useState("");

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  async function run(
    cursor = "",

    change?: object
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

      const path =
        "/api/admin/connections";

      if (change) {
        const res =
          await fetch(
            path,

            {
              method: "POST",

              headers,

              body:
                JSON.stringify(change)
            }
          );

        if (!res.ok) {
          throw Error(
            "Change not confirmed. Refresh before trying again."
          );
        }
      }

      const page =
        await fetch(
          path +
          "?after=" +
          encodeURIComponent(cursor),

          {
            headers,

            cache:
              "no-store"
          }
        );

      if (!page.ok) {
        throw Error(
          "Unable to load connections. Check owner access."
        );
      }

      const data =
        await page.json();

      set(
        old =>
          cursor

            ? [
                ...old,
                ...data.items
              ]

            : data.items
      );

      more(data.next);

      say(
        change

          ? "Change saved. List refreshed."

          : ""
      );
    } catch (e) {
      set([]);

      more("");

      say(
        e instanceof Error

          ? e.message

          : "Refresh the list."
      );
    } finally {
      lock(false);
    }
  }

  useEffect(() => {
    void run();
  }, []);

  function change(
    item: Item,

    action: string
  ) {
    const reason =
      window.prompt(
        "Reason for " +
        action +
        " (1–500 characters)"
      )?.trim();

    if (!reason) {
      return;
    }

    if (reason.length > 500) {
      say(
        "Shorten the reason to 500 characters."
      );

      return;
    }

    if (
      action === "revoke" &&

      !window.confirm(
        "Revoke this key? Resuming will not restore it."
      )
    ) {
      return;
    }

    void run(
      "",

      {
        id:
          item.id,

        version:
          item.version,

        action,

        reason
      }
    );
  }

  return (
    <section className="space-y-4">
      <p>
        Website demo directory access only.
        Pausing blocks further CORE lookups.
        Local navigation remains available.
        Revocation requires a fresh deployment
        key.
      </p>

      <button
        className="underline"

        disabled={busy}

        onClick={() => run()}
      >
        Refresh list
      </button>

      <p role="status">
        {busy
          ? "Working…"
          : message}
      </p>

      {!busy &&
        !items.length &&
        !message && (
          <p>
            No registered products yet.
          </p>
        )}

      {items.map(
        item => (
          <article
            key={item.id}

            className="space-y-2 break-words rounded-xl bg-slate-900 p-5"
          >
            <h2 className="font-semibold text-cyan-200">
              {item.project}
            </h2>

            <p>
              Product · {item.id}
            </p>

            <p>
              {item.mode}

              {" · Protocol "}

              {item.protocol}

              {" · Revision "}

              {item.version}
            </p>

            <p>
              {item.paused
                ? "Paused"
                : "Permitted"}

              {" · "}

              {item.issued
                ? "Key issued"
                : "No key"}

              {" · "}

              {new Date(
                item.updated
              ).toLocaleString(
                "en-ZA"
              )}
            </p>

            <p>
              Last verified directory request
              {" · "}

              {item.lastContact

                ? new Date(
                    item.lastContact
                  ).toLocaleString(
                    "en-ZA"
                  )

                : "No contact recorded"}
            </p>

            {item.throttled && (
              <p className="text-amber-200">
                Last rate limit
                {" · "}

                {new Date(
                  item.throttled
                ).toLocaleString(
                  "en-ZA"
                )}
              </p>
            )}

            <button
              disabled={busy}

              className="mr-5 text-cyan-200"

              onClick={() =>
                change(
                  item,

                  item.paused
                    ? "resume"
                    : "pause"
                )
              }
            >
              {item.paused
                ? "Resume"
                : "Pause"}
            </button>

            {item.issued && (
              <button
                disabled={busy}

                className="text-rose-200"

                onClick={() =>
                  change(
                    item,
                    "revoke"
                  )
                }
              >
                Revoke key
              </button>
            )}
          </article>
        )
      )}

      {next && (
        <button
          className="underline"

          disabled={busy}

          onClick={() =>
            run(next)
          }
        >
          Load more
        </button>
      )}
    </section>
  );
}

export default function Connections() {
  const [user, set] =
    useState<User | null>();

  useEffect(() => {
    const auth =
      clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,
        set
      );
    }

    set(null);
  }, []);

  return (
    <main className="mx-auto max-w-4xl space-y-5 px-6 py-12 text-white">
      <h1 className="text-3xl font-semibold">
        Product connections
      </h1>

      {user ? (
        <Manager
          key={user.uid}

          user={user}
        />
      ) : (
        <p>
          {user === undefined

            ? "Checking account…"

            : "Sign in as owner."}
        </p>
      )}
    </main>
  );
}
