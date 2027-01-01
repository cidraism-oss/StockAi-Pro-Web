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

import type {
  Service,
  State
} from "@/lib/infrastructure";

const names: Record<
  Service,
  string
> = {
  workers:
    "Additional workers",

  localAI:
    "Private AI",

  training:
    "Model training",

  storage:
    "Offsite storage",

  backups:
    "Offsite backups",

  replica:
    "Database replication"
};

type Row = {
  service: Service;

  enabled: boolean;

  status: string;

  ready: boolean;

  requires: Service[];

  checkedAt: number;
};

type View = State & {
  services: Row[];

  history: {
    version: number;

    at: number;

    by: string;

    reason: string;

    enabled: boolean;

    changed: Service[];
  }[];
};

const label = (
  ids: Service[]
) =>
  ids.map(
    s => names[s]
  ).join(", ");

const time = (
  n: number
) =>
  new Date(n).toLocaleString(
    "en-ZA",
    {
      timeZone:
        "Africa/Johannesburg"
    }
  ) + " SAST";

const button =
  "rounded-lg border border-cyan-300/50 px-3 py-2 disabled:opacity-40";

async function request(
  user: User,
  path = "",
  body?: object
) {
  const res = await fetch(
    "/api/admin/infrastructure" +
      path,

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

      body: body
        ? JSON.stringify(body)
        : undefined
    }
  );

  const data = await res.json();

  if (!res.ok) {
    throw Error(
      data.error ||
        "Check owner access and refresh."
    );
  }

  return data;
}

function Panel({
  user
}: {
  user: User;
}) {
  const [view, set] =
    useState<View>();

  const [reason, choose] =
    useState("");

  const [busy, lock] =
    useState(true);

  const [message, say] =
    useState("Loading settings…");

  const [now, tick] =
    useState(0);

  useEffect(() => {
    let active = true;

    const timer = setInterval(
      () => tick(Date.now()),
      15000
    );

    request(user)
      .then(d => {
        if (active) {
          set(d);

          tick(Date.now());

          say("");
        }
      })
      .catch(() => {
        if (active) {
          say(
            "Sign in with the verified owner account and refresh."
          );
        }
      })
      .finally(() => {
        if (active) {
          lock(false);
        }
      });

    return () => {
      active = false;

      clearInterval(timer);
    };
  }, [user]);

  async function run(
    row?: Row,
    save = false
  ) {
    if (busy) return;

    let body: object | undefined;

    if (
      row &&
      save &&
      view
    ) {
      if (!reason) return;

      const affected =
        new Set<Service>([
          row.service
        ]);

      if (row.enabled) {
        for (
          const parent of affected
        ) {
          for (
            const r of view.services
          ) {
            if (
              r.requires.includes(
                parent
              )
            ) {
              affected.add(
                r.service
              );
            }
          }
        }
      }

      const impact =
        view.services
          .filter(
            r =>
              affected.has(
                r.service
              ) &&
              r.enabled === row.enabled
          )
          .map(
            r => r.service
          );

      if (
        !confirm(
          (
            row.enabled
              ? "Disable "
              : "Enable "
          ) +
          label(impact) +
          "? Changes may affect running services or costs."
        )
      ) {
        return;
      }

      body = {
        service: row.service,

        enabled: !row.enabled,

        impact,

        reason,

        confirmed: true,

        version: view.version
      };
    }

    lock(true);

    say("Working…");

    try {
      let result =
        "Settings refreshed.";

      if (body) {
        const d = await request(
          user,
          "",
          body
        );

        result =
          "Saved version " +
          d.version +
          ".";

        choose("");
      } else if (row) {
        const d = await request(
          user,
          "/check",
          {
            service: row.service
          }
        );

        result =
          names[row.service] +
          (
            d.passed
              ? " check passed."
              : " check failed or was superseded."
          );
      }

      set(
        await request(user)
      );

      tick(Date.now());

      say(result);
    } catch (e) {
      set(undefined);

      say(
        (
          e instanceof Error
            ? e.message
            : "Request unconfirmed."
        ) +
        " Refresh to verify the saved settings."
      );
    } finally {
      lock(false);
    }
  }

  const fresh = (
    r: Row
  ): boolean =>
    r.status === "passed" &&

    now - r.checkedAt < 900000 &&

    r.requires.every(
      s =>
        view?.services.some(
          p =>
            p.service === s &&
            p.enabled &&
            fresh(p)
        )
    );

  return (
    <main className="glass-panel mx-auto max-w-6xl space-y-5 p-6">
      <h1 className="gradient-text text-3xl font-bold">
        Website infrastructure
      </h1>

      <p>
        Checks last 15 minutes.
        Switches control permission to
        use configured services.
        They do not purchase hardware
        or cancel provider contracts.
      </p>

      <button
        className={button}
        disabled={busy}
        onClick={() => run()}
      >
        Refresh
      </button>

      <p role="status">
        {message}
      </p>

      {view && (
        <>
          <label>
            Change reason{" "}

            <select
              className="rounded bg-slate-950 p-2"
              disabled={busy}
              value={reason}
              onChange={e =>
                choose(
                  e.target.value
                )
              }
            >
              <option value="">
                Select a reason
              </option>

              {[
                "commissioning",
                "maintenance",
                "capacity",
                "cost",
                "incident",
                "rollback"
              ].map(r => (
                <option
                  key={r}
                  value={r}
                >
                  {r}
                </option>
              ))}
            </select>
          </label>

          <p>
            Version {view.version}
            {" · "}

            {
              view.services.filter(
                r => r.enabled
              ).length
            }

            {" of "}

            {view.services.length}

            {" switches on"}
          </p>

          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {view.services.map(r => (
              <section
                key={r.service}
                className="space-y-3 rounded-xl border border-white/20 p-4"
              >
                <h2 className="text-xl">
                  {names[r.service]}

                  {" · "}

                  {r.enabled
                    ? "On"
                    : "Off"}
                </h2>

                <p>
                  Check
                  {" · "}

                  {
                    r.status === "passed" &&
                    now - r.checkedAt >= 900000
                      ? "expired"
                      : r.status
                  }
                </p>

                {!!r.checkedAt && (
                  <p>
                    {time(r.checkedAt)}
                  </p>
                )}

                {!!r.requires.length && (
                  <p>
                    Requires{" "}
                    {label(r.requires)}
                  </p>
                )}

                <p>
                  {r.service === "storage"
                    ? "Checks bucket access only."

                    : r.service === "backups"
                      ? "Checks encryption and decryption in memory only."

                      : "Checks the configured health endpoint."}
                </p>

                <div className="flex flex-wrap gap-2">
                  <button
                    className={button}

                    disabled={
                      busy ||
                      r.status ===
                        "unconfigured"
                    }

                    onClick={() =>
                      run(r)
                    }
                  >
                    Test
                  </button>

                  <button
                    className={button}

                    disabled={
                      busy ||

                      !reason ||

                      (
                        !r.enabled &&
                        (
                          !r.ready ||
                          !fresh(r)
                        )
                      )
                    }

                    onClick={() =>
                      run(r, true)
                    }
                  >
                    {r.enabled
                      ? "Disable"
                      : "Enable"}
                  </button>
                </div>
              </section>
            ))}
          </div>

          <h2 className="text-xl">
            Latest changes
          </h2>

          {!view.history.length && (
            <p>
              No recorded changes.
            </p>
          )}

          {view.history.map(h => (
            <p
              key={h.version}
              className="break-words"
            >
              {time(h.at)}

              {" · "}

              {h.by}

              {" · "}

              {h.enabled
                ? "Enabled"
                : "Disabled"}

              {" "}

              {label(h.changed)}

              {" · "}

              {h.reason}
            </p>
          ))}
        </>
      )}
    </main>
  );
}

export default function Infrastructure() {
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
        <Panel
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
