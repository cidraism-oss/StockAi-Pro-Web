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

const labels = {
  uploads:
    "Blocked uploads",

  policy:
    "Policy blocks",

  changes:
    "Engine actions",

  assistant:
    "Live assistant requests"
};

type Key = keyof typeof labels;

type Limits = Record<Key, number>;

const keys =
  Object.keys(labels) as Key[];

type Entry = {
  at: number;

  actor: string;

  area: string;

  decision: string;

  reason: string;

  digest: string;
};

type Report = {
  limits: Limits;

  version: number;

  total: number;

  pending: number;

  high: number;

  health: {
    at: number;

    errors: number;

    warnings: string[];
  } | null;

  holds: {
    actor: string;

    until: number;

    incident: string;
  }[];

  more: boolean;

  blocked: Entry[];

  uploads: Entry[];

  changes: {
    version: number;

    at: number;

    by: string;

    reason: string;

    before: Limits;

    limits: Limits;
  }[];
};

const time = (
  value: number
) =>
  new Date(value)
    .toLocaleString(
      "en-ZA",

      {
        timeZone:
          "Africa/Johannesburg"
      }
    );

async function request(
  user: User,

  body?: object
): Promise<Report> {
  const token =
    await user.getIdToken();

  const res = await fetch(
    "/api/admin/shield/controls",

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

  return body
    ? request(user)
    : res.json();
}

function Panel({
  user
}: {
  user: User;
}) {
  const [data, set] =
    useState<Report>();

  const [msg, say] =
    useState(
      "Loading security controls…"
    );

  const [busy, lock] =
    useState(false);

  useEffect(() => {
    let active = true;

    request(user)
      .then(result => {
        if (active) {
          set(result);

          say("");
        }
      })
      .catch(() => {
        if (active) {
          say(
            "Security controls unavailable. Check owner access."
          );
        }
      });

    return () => {
      active = false;
    };
  }, [user]);

  async function save(
    form: HTMLFormElement
  ) {
    if (busy || !data) {
      return;
    }

    lock(true);

    const fields =
      new FormData(form);

    try {
      const limits =
        Object.fromEntries(
          keys.map(
            key => [
              key,

              Number(
                fields.get(key)
              )
            ]
          )
        );

      set(
        await request(
          user,

          {
            limits,

            reason:
              fields.get("reason"),

            version:
              data.version
          }
        )
      );

      say(
        "Monitoring settings saved."
      );
    } catch {
      say(
        "Save unconfirmed. Refresh and check the change history."
      );
    } finally {
      lock(false);
    }
  }

  const health = data?.health;

  return (
    <section
      className="
        glass-panel
        mx-auto
        my-4
        max-w-5xl
        space-y-4
        break-words
        p-6
      "
    >
      <div
        className="
          flex
          justify-between
        "
      >
        <h2
          className="
            gradient-text
            text-2xl
            font-bold
          "
        >
          Shield control centre
        </h2>

        <button
          onClick={() =>
            location.reload()
          }

          disabled={busy}
        >
          Refresh
        </button>
      </div>

      <p role="status">
        {msg}
      </p>

      {data && (
        <>
          <p>
            Latest {data.total} incidents

            {" · "}

            {data.pending} unresolved

            {" · "}

            {data.high} high priority
          </p>

          <p className="text-amber-200">
            {health

              ? "Last background scan " +

                time(health.at) +

                " SAST · " +

                health.errors +

                " errors " +

                health.warnings.join(" · ")

              : "No background scan recorded yet."}
          </p>

          <details>
            <summary>
              Active restrictions

              {" · "}

              {data.holds.length}

              {data.more ? "+" : ""}
            </summary>

            {data.holds.map(
              restriction => (
                <p key={restriction.actor}>
                  <a
                    className="
                      text-cyan-200
                      underline
                    "

                    href={
                      "/admin-portal/security?id=" +

                      encodeURIComponent(
                        restriction.incident
                      )
                    }
                  >
                    {restriction.actor}

                    {" · until "}

                    {time(
                      restriction.until
                    )}

                    {" SAST · Manage"}
                  </a>
                </p>
              )
            )}

            {data.more && (
              <p>
                Showing the first 50 by expiry.
              </p>
            )}
          </details>

          <details>
            <summary>
              Detection thresholds

              {" · version "}

              {data.version}
            </summary>

            <form
              key={data.version}

              className="space-y-3"

              onSubmit={event => {
                event.preventDefault();

                void save(
                  event.currentTarget
                );
              }}
            >
              <p>
                Review count per account or
                worker in ten minutes.
                High starts at twice this count.
              </p>

              {keys.map(
                key => (
                  <label
                    className="block"

                    key={key}
                  >
                    {labels[key]}

                    {" "}

                    <input
                      className="
                        rounded
                        bg-slate-900
                        p-2
                      "

                      name={key}

                      required

                      type="number"

                      min={1}

                      max={100}

                      step={1}

                      defaultValue={
                        data.limits[key]
                      }
                    />
                  </label>
                )
              )}

              <textarea
                className="
                  block
                  w-full
                  rounded
                  bg-slate-900
                  p-2
                "

                name="reason"

                required

                maxLength={500}

                aria-label="Reason for change"

                placeholder="Reason for change"
              />

              <button
                disabled={busy}

                className="text-cyan-200"
              >
                Save thresholds
              </button>
            </form>
          </details>

          {(
            [
              "blocked",

              "uploads"
            ] as const
          ).map(
            key => (
              <details key={key}>
                <summary>
                  {key === "blocked"

                    ? "Quarantine fingerprints"

                    : "Upload decisions"}

                  {" · latest 30"}
                </summary>

                {data[key].map(
                  (entry, index) => (
                    <p
                      className="
                        break-all
                        border-b
                        py-2
                      "

                      key={index}
                    >
                      {time(entry.at)}

                      {" · "}

                      {entry.area}

                      {" · "}

                      {entry.actor}

                      {" · "}

                      {entry.decision}

                      {" · "}

                      {entry.reason}

                      {" · "}

                      {entry.digest ||
                        "No fingerprint"}
                    </p>
                  )
                )}
              </details>
            )
          )}

          <details>
            <summary>
              Threshold change history
              {" · latest 20"}
            </summary>

            {data.changes.map(
              change => (
                <div
                  key={change.version}

                  className="
                    border-b
                    py-2
                  "
                >
                  <p>
                    {time(change.at)}

                    {" · "}

                    {change.by}

                    {" · "}

                    {change.reason}
                  </p>

                  {keys.map(
                    key => (
                      <span key={key}>
                        {labels[key]}

                        {" "}

                        {change.before[key]}

                        {" → "}

                        {change.limits[key]}

                        {" "}
                      </span>
                    )
                  )}
                </div>
              )
            )}
          </details>
        </>
      )}
    </section>
  );
}

export default function SecurityLayout({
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
        <Panel
          key={user.uid}

          user={user}
        />
      )}

      {children}
    </>
  );
}
