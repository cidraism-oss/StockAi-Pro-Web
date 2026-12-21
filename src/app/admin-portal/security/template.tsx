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

type Row = {
  id: string;
  version: string;
  at: number;
  actor: string;
  reason: string;
};

type Report = {
  rows: Row[];

  next: string;

  history: {
    id: string;
    by: string;
    at: number;
    action: string;
    note: string;
  }[];
};

const time = (at: number) =>
  new Date(at).toLocaleString(
    "en-ZA",
    {
      timeZone: "Africa/Johannesburg"
    }
  );

function Register({
  user
}: {
  user: User;
}) {
  const [data, set] =
    useState<Report>();

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  async function request(
    after = "",
    body?: object
  ) {
    if (busy) return;

    lock(true);
    say("");

    try {
      const token =
        await user.getIdToken();

      const res = await fetch(
        "/api/admin/shield/quarantine?after=" +
          encodeURIComponent(after),
        {
          method: body
            ? "POST"
            : "GET",

          headers: {
            Authorization:
              "Bearer " + token,

            "Content-Type":
              "application/json"
          },

          cache: "no-store",

          body: body
            ? JSON.stringify(body)
            : undefined
        }
      );

      if (res.status === 409) {
        set(undefined);

        say(
          "This record changed. Reload the register before deciding."
        );

        return;
      }

      if (!res.ok) {
        throw Error();
      }

      if (body) {
        window.location.reload();
      } else {
        set(await res.json());
      }
    } catch {
      say(
        body
          ? "Decision unconfirmed. Check the history before retrying."
          : "Could not load the register. Check owner access."
      );
    } finally {
      lock(false);
    }
  }

  return (
    <details
      className="glass-panel mx-auto my-4 max-w-5xl break-words p-6"
    >
      <summary
        className="cursor-pointer"
      >
        Review upload quarantine
      </summary>

      <p>
        Release removes a fingerprint
        block for all users in that area.
        Every new upload still goes
        through validation.
      </p>

      <button
        disabled={busy}
        onClick={() => request()}
      >
        Load first 20 by fingerprint
      </button>

      <p role="status">
        {busy
          ? "Working…"
          : message}
      </p>

      {data && (
        <>
          {!data.rows.length && (
            <p>
              No blocks on this page.
            </p>
          )}

          {data.rows.map(r => (
            <details
              key={r.id + r.version}
              className="my-3"
            >
              <summary
                className="cursor-pointer"
              >
                {time(r.at)}
                {" · "}
                {r.id}
              </summary>

              <p>
                Uploader {r.actor}
                {" · "}
                {r.reason}
              </p>

              <form
                onSubmit={e => {
                  e.preventDefault();

                  const f =
                    new FormData(
                      e.currentTarget
                    );

                  const action =
                    f.get("action");

                  const confirmed =
                    action === "release" &&
                    window.confirm(
                      "Release this fingerprint for all users?\n" +
                        r.id
                    );

                  if (
                    action === "release" &&
                    !confirmed
                  ) {
                    return;
                  }

                  void request("", {
                    id: r.id,

                    version: r.version,

                    action,

                    confirmed,

                    note: f.get("note")
                  });
                }}
              >
                <label>
                  Review reason, without
                  sensitive information

                  <textarea
                    className="block w-full bg-slate-900"
                    required
                    name="note"
                    maxLength={500}
                  />
                </label>

                <label>
                  Decision{" "}

                  <select
                    className="bg-slate-900"
                    name="action"
                  >
                    <option value="keep">
                      Keep blocked
                    </option>

                    <option value="release">
                      Release fingerprint
                    </option>
                  </select>
                </label>

                <button
                  className="ml-4"
                  disabled={busy}
                >
                  Save and refresh
                </button>
              </form>
            </details>
          ))}

          {data.next && (
            <button
              disabled={busy}
              onClick={() =>
                request(data.next)
              }
            >
              Next 20
            </button>
          )}

          <h3 className="mt-4">
            Latest 10 decisions
          </h3>

          {data.history.map((h, i) => (
            <p key={i}>
              {time(h.at)}
              {" · "}
              {h.by}
              {" · "}
              {h.action}
              {" · "}
              {h.id}
              {" · "}
              {h.note}
            </p>
          ))}
        </>
      )}
    </details>
  );
}

export default function SecurityTemplate({
  children
}: {
  children: React.ReactNode;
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

  return (
    <>
      {user && (
        <Register
          key={user.uid}
          user={user}
        />
      )}

      {children}
    </>
  );
}
