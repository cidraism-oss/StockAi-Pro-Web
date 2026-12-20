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
  project: string;
  stage: string;
};

type Detail = Row & {
  version: string;
  review: boolean;
  canResume: boolean;
  owner: string;
  mode: string;
  status: string;
  label: string;
  reason?: string;
  attempts?: number;
  cost: number;
  profiles: string[];

  files: {
    path: string;
    status: string;
  }[];

  events: {
    at: number;
    action: string;
    reason: string;
    stage: string;
  }[];
};

const home =
  "/admin-portal/recovery";

const link =
  "text-cyan-200 underline";

const button =
  "rounded-xl border border-cyan-300/50 px-4 py-2 disabled:opacity-50";

function Centre({
  user
}: {
  user: User;
}) {
  const [rows, list] =
    useState<Row[]>([]);

  const [next, more] =
    useState("");

  const [item, show] =
    useState<Detail>();

  const [note, say] =
    useState("Loading…");

  const [reason, write] =
    useState("");

  const [busy, lock] =
    useState(false);

  async function request(
    body?: object
  ) {
    const token =
      await user.getIdToken();

    const res = await fetch(
      "/api/admin/recovery" +
        location.search,

      {
        method: body
          ? "POST"
          : "GET",

        cache: "no-store",

        headers: {
          Authorization:
            "Bearer " + token,

          "Content-Type":
            "application/json"
        },

        body: body
          ? JSON.stringify(body)
          : undefined
      }
    );

    if (!res.ok) {
      throw Error();
    }

    return res.json();
  }

  useEffect(() => {
    let active = true;

    request()
      .then(data => {
        if (!active) return;

        if (data.id) {
          show(data);
        } else {
          list(data.rows);

          more(data.next);
        }

        say(
          data.rows?.length === 0
            ? "No failed Website demos on this page."
            : ""
        );
      })
      .catch(() => {
        if (active) {
          say(
            "Unable to load. Check owner access and refresh."
          );
        }
      });

    return () => {
      active = false;
    };
  }, []);

  async function decide(
    action: string
  ) {
    if (
      !item ||
      busy ||
      !reason.trim()
    ) {
      return;
    }

    lock(true);

    try {
      await request({
        id: item.id,

        version: item.version,

        action,

        reason
      });

      if (
        clientAuth()?.currentUser?.uid ===
        user.uid
      ) {
        location.reload();
      }
    } catch {
      say(
        "Decision unconfirmed. Refresh and check the history before trying again."
      );
    }
  }

  return (
    <section className="glass-panel mx-auto max-w-5xl space-y-4 break-words p-6">

      <h1 className="gradient-text text-3xl font-bold">
        Website build recovery
      </h1>

      <a
        className={link}
        href={home}
      >
        Failed demos
      </a>

      <p role="status">
        {note}
      </p>

      {rows.map(r => (
        <p key={r.id}>
          <a
            className={link}

            href={
              home +
              "?id=" +
              encodeURIComponent(r.id)
            }
          >
            {r.project} · {r.id}
          </a>

          {" — "}

          {r.stage}
        </p>
      ))}

      {next && (
        <a
          className={link}

          href={
            home +
            "?after=" +
            encodeURIComponent(next)
          }
        >
          Next page
        </a>
      )}

      {item && (
        <>
          <h2 className="text-xl">
            {item.project}
            {" · "}
            {item.mode}
            {" · "}
            {item.status}
          </h2>

          <p>
            Build {item.id}
            {" · "}
            Customer {item.owner}
          </p>

          <p>
            {item.label}
            {" · "}
            Current step {item.stage}
            {" · "}
            Attempts {item.attempts ?? 0}
          </p>

          <p>
            {item.reason ||
              "No additional failure reason recorded."}
          </p>

          <p>
            Recorded cost{" "}

            {Number.isFinite(item.cost)
              ? "R" +
                (item.cost / 100).toFixed(2)
              : "unknown"}
          </p>

          <p>
            Generation profiles
            {" · "}

            {item.profiles.join(", ") ||
              "None recorded"}
          </p>

          <details>
            <summary>
              Generated files
              {" · "}

              {
                item.files.filter(
                  f => f.status === "complete"
                ).length
              }

              {" saved"}
            </summary>

            {item.files.map(f => (
              <p key={f.path}>
                {f.status}
                {" · "}
                {f.path}
              </p>
            ))}
          </details>

          <p className="text-amber-200">
            Provider billing is unverified.
            Check pending requests against
            provider records.
          </p>

          {item.review && (
            <>
              <p>
                {item.canResume
                  ? "Resume retries this step. Later steps may incur AI costs."
                  : "Manual retry is blocked. Investigate before any further processing."}
              </p>

              <textarea
                className="w-full rounded-xl bg-slate-950 p-3"

                maxLength={500}

                aria-label="Decision reason"

                placeholder="Record your reason without credentials"

                value={reason}

                onChange={e =>
                  write(e.target.value)
                }
              />

              <div className="flex flex-wrap gap-3">

                <button
                  className={button}

                  disabled={
                    busy ||
                    !reason.trim()
                  }

                  onClick={() =>
                    decide("suspend")
                  }
                >
                  Keep suspended
                </button>

                {item.canResume && (
                  <button
                    className={button}

                    disabled={
                      busy ||
                      !reason.trim()
                    }

                    onClick={() =>
                      decide("resume")
                    }
                  >
                    Resume {item.stage}
                  </button>
                )}

              </div>
            </>
          )}

          <h2>
            Latest recovery decisions
          </h2>

          {item.events.map(e => (
            <p key={e.at}>
              {new Date(
                e.at
              ).toLocaleString(
                "en-ZA",

                {
                  timeZone:
                    "Africa/Johannesburg"
                }
              )}

              {" · "}

              {e.action}

              {" · "}

              {e.stage}

              {" · "}

              {e.reason}
            </p>
          ))}

        </>
      )}

    </section>
  );
}

export default function Recovery() {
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

  return user
    ? (
        <Centre
          key={user.uid}
          user={user}
        />
      )
    : (
        <p>
          Sign in with the owner account.
        </p>
      );
}
