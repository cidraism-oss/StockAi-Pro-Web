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

type Report = {
  now: number;

  warnings: string[];

  alerts: {
    feed: keyof typeof labels;

    actor: string;

    count: number;

    last: number;

    level: string;
  }[];
};

const time = (
  value: number
) =>
  new Date(value)
    .toLocaleTimeString(
      "en-ZA",

      {
        timeZone:
          "Africa/Johannesburg"
      }
    );

function Panel({
  user
}: {
  user: User;
}) {
  const [report, set] =
    useState<Report>();

  const [error, warn] =
    useState(false);

  const [refresh, tick] =
    useState(0);

  useEffect(() => {
    let stopped = false;

    let timer:
      ReturnType<typeof setTimeout>;

    const controller =
      new AbortController();

    async function load() {
      if (document.hidden) {
        return;
      }

      try {
        const token =
          await user.getIdToken();

        if (stopped) {
          return;
        }

        const res = await fetch(
          "/api/admin/shield",

          {
            headers: {
              Authorization:
                "Bearer " + token
            },

            cache: "no-store",

            signal:
              AbortSignal.any([
                controller.signal,

                AbortSignal.timeout(
                  20000
                )
              ])
          }
        );

        if (stopped) {
          return;
        }

        if (res.status === 403) {
          set(undefined);

          warn(false);

          return;
        }

        if (!res.ok) {
          throw Error();
        }

        const data: Report =
          await res.json();

        if (stopped) {
          return;
        }

        set(data);

        warn(false);
      } catch {
        if (stopped) {
          return;
        }

        set(undefined);

        warn(true);
      }

      if (!stopped) {
        timer = setTimeout(
          load,

          120000
        );
      }
    }

    const visible = () => {
      if (!document.hidden) {
        tick(
          value => value + 1
        );
      }
    };

    document.addEventListener(
      "visibilitychange",

      visible
    );

    void load();

    return () => {
      stopped = true;

      controller.abort();

      clearTimeout(timer);

      document.removeEventListener(
        "visibilitychange",

        visible
      );
    };
  }, [
    user,

    refresh
  ]);

  if (
    !report &&

    !error
  ) {
    return null;
  }

  return (
    <aside
      className="
        glass-panel
        mx-auto
        my-3
        max-w-6xl
        space-y-2
        p-4
        text-white
      "
    >
      <div
        className="
          flex
          flex-wrap
          justify-between
          gap-3
        "
      >
        <strong className="text-cyan-200">
          StockAI-Shield · Last 10 minutes
        </strong>

        <button
          className="underline"

          onClick={() =>
            tick(
              value => value + 1
            )
          }
        >
          Refresh
        </button>
      </div>

      <p role="status">
        {error

          ? "Monitoring unavailable. Refresh to retry."

          : report &&

            report.alerts.length +

            " alerts · checked at " +

            time(report.now) +

            " SAST"}
      </p>

      {report?.warnings.map(
        warning => (
          <p
            className="text-amber-200"

            key={warning}
          >
            {warning}
          </p>
        )
      )}

      {report?.alerts.map(
        alert => (
          <p
            key={
              alert.feed +

              ":" +

              alert.actor
            }

            className={
              alert.level === "High"

                ? "break-all text-rose-300"

                : "break-all text-amber-200"
            }
          >
            {alert.level}

            {" · "}

            {labels[alert.feed]}

            {" · "}

            {alert.count}

            {" · "}

            {alert.actor}

            {" · latest "}

            {time(alert.last)}
          </p>
        )
      )}
    </aside>
  );
}

export default function ShieldMonitor() {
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
          user={user}

          key={user.uid}
        />
      )

    : null;
}
