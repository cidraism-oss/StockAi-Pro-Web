"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

type Project = {
  job: string;
  title: string;
  status: string;
  progress: number;
  test: boolean;
};

type Page = {
  projects: Project[];
  next: string;
};

const labels: Record<string, string> = {
  queued:
    "Waiting in the queue",

  running:
    "Building your Website",

  held:
    "On hold",

  failed:
    "Build interrupted",

  completed:
    "Website packaged",

  verifying:
    "Checking the package",

  verified:
    "Waiting for a hosting worker",

  starting:
    "Starting your preview",

  waiting:
    "Waiting for the host",

  ready:
    "Preview available",

  expired:
    "Preview closed. You can request another session.",

  verification_failed:
    "Package needs review",

  hosting_failed:
    "Hosting needs review",

  retry:
    "Please wait five seconds before opening again."
};

function enter(
  url: string,
  ticket: string
) {
  const target = new URL(url);

  if (
    target.protocol !== "https:" ||

    target.pathname !== "/_open" ||

    !/^[a-f0-9]{64}$/.test(ticket)
  ) {
    throw Error();
  }

  const form =
    document.createElement("form");

  const field =
    document.createElement("input");

  form.method = "post";

  form.action = target.href;

  field.type = "hidden";

  field.name = "ticket";

  field.value = ticket;

  form.append(field);

  document.body.append(form);

  form.submit();

  form.remove();
}

function Panel({
  user
}: {
  user: User;
}) {
  const [page, show] =
    useState<Page>();

  const [after, move] =
    useState("");

  const [job, choose] =
    useState("");

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  const [alerts, enable] =
    useState(false);

  const [notice, note] =
    useState("");

  const last = useRef(
    new Map<string, string>()
  );

  const selected =
    page?.projects.find(
      p => p.job === job
    );

  const refresh = useCallback(
    async (
      cursor: string,
      open = false
    ) => {
      const current = () =>
        clientAuth()
          ?.currentUser
          ?.uid === user.uid;

      lock(true);

      try {
        const token =
          await user.getIdToken();

        const headers = {
          Authorization:
            "Bearer " + token,

          "Content-Type":
            "application/json"
        };

        let project = selected;

        if (!open) {
          const res = await fetch(
            "/api/portal/website-projects?after=" +
              encodeURIComponent(cursor),

            {
              headers,

              cache: "no-store",

              signal:
                AbortSignal.timeout(
                  15000
                )
            }
          );

          if (!res.ok) {
            throw Error();
          }

          const data: Page =
            await res.json();

          if (!current()) {
            return;
          }

          project =
            data.projects.find(
              p => p.job === job
            ) ?? data.projects[0];

          show(data);

          move(cursor);

          choose(
            project?.job ?? ""
          );
        }

        if (!project) {
          return say("");
        }

        let state = project.status;

        let end = "";

        if (state === "completed") {
          const res = await fetch(
            "/api/portal/website-preview",

            {
              method: "POST",

              headers,

              cache: "no-store",

              signal:
                AbortSignal.timeout(
                  15000
                ),

              body: JSON.stringify({
                job: project.job,

                action: open
                  ? "open"
                  : "status"
              })
            }
          );

          if (res.status === 404) {
            return say(
              "Awaiting deployment or access approval."
            );
          }

          if (!res.ok) {
            throw Error();
          }

          const data =
            await res.json();

          if (!current()) {
            return;
          }

          state = data.state;

          if (state === "ready") {
            if (open) {
              return enter(
                data.url,

                data.ticket
              );
            }

            end =
              " · Closes " +

              new Date(
                data.expires
              ).toLocaleString(
                "en-ZA",

                {
                  timeZone:
                    "Africa/Johannesburg"
                }
              ) +

              " SAST";
          }
        }

        const label =
          labels[state] ??
          "Status unavailable";

        say(label + end);

        const key = state + end;

        if (
          alerts &&

          last.current.get(
            project.job
          ) !== key &&

          [
            "ready",
            "failed",
            "verification_failed",
            "hosting_failed",
            "expired"
          ].includes(state)
        ) {
          try {
            new Notification(
              "StockAI-Pro",

              {
                body: label,

                tag:
                  "stockai-" +
                  project.job
              }
            );

            last.current.set(
              project.job,

              key
            );
          } catch {
            enable(false);

            note(
              "Browser alerts unavailable. Updates still appear here."
            );
          }
        }
      } catch {
        say(
          "Could not refresh. Check your connection and try again."
        );
      } finally {
        lock(false);
      }
    },

    [
      user,
      selected,
      alerts,
      job
    ]
  );

  useEffect(() => {
    if (
      !page ||
      busy ||
      !selected
    ) {
      return;
    }

    const timer =
      window.setTimeout(
        () => {
          if (
            !document.hidden ||
            alerts
          ) {
            void refresh(after);
          }
        },

        60000
      );

    const resume = () => {
      if (!document.hidden) {
        window.clearTimeout(
          timer
        );

        void refresh(after);
      }
    };

    document.addEventListener(
      "visibilitychange",

      resume
    );

    return () => {
      window.clearTimeout(
        timer
      );

      document.removeEventListener(
        "visibilitychange",

        resume
      );
    };
  }, [
    page,
    busy,
    selected,
    alerts,
    after,
    refresh
  ]);

  async function toggle() {
    if (alerts) {
      enable(false);

      note("");

      return;
    }

    try {
      if (
        !("Notification" in window) ||

        await Notification
          .requestPermission() !==
          "granted"
      ) {
        throw Error();
      }

      enable(true);

      note(
        "Alerts enabled while this portal stays open."
      );
    } catch {
      note(
        "Browser alerts unavailable. Updates still appear here."
      );
    }
  }

  return (
    <section
      className="glass-panel mx-auto my-4 max-w-6xl space-y-4 p-6 print:hidden"
    >
      <h2
        className="text-xl font-semibold text-cyan-200"
      >
        Website builds and previews
      </h2>

      <div
        className="flex flex-wrap gap-5"
      >
        <button
          disabled={busy}

          onClick={() =>
            refresh(after)
          }
        >
          {page
            ? "Refresh builds"
            : "Load my Websites"}
        </button>

        {after && (
          <button
            disabled={busy}

            onClick={() =>
              refresh("")
            }
          >
            First page
          </button>
        )}

        {page?.next && (
          <button
            disabled={busy}

            onClick={() =>
              refresh(page.next)
            }
          >
            Next page
          </button>
        )}
      </div>

      {page &&
        !page.projects.length && (
          <p>
            No Website builds on this page.
          </p>
        )}

      {selected && (
        <>
          <p>
            The selected project refreshes
            every minute while this tab
            is visible.
          </p>

          <button
            disabled={busy}

            onClick={toggle}

            aria-pressed={alerts}
          >
            {alerts
              ? "Turn off browser alerts"
              : "Enable browser alerts"}
          </button>

          <p>{notice}</p>

          <label>
            Project

            <select
              className="block w-full bg-slate-900 p-3"

              disabled={busy}

              value={job}

              onChange={e => {
                choose(
                  e.target.value
                );

                say(
                  "Refresh now or wait for the next check."
                );
              }}
            >
              {page?.projects.map(
                p => (
                  <option
                    key={p.job}

                    value={p.job}
                  >
                    {p.title}

                    {" "}

                    {p.test
                      ? "(Test)"
                      : ""}

                    {" · "}

                    {p.job}
                  </option>
                )
              )}
            </select>
          </label>

          <p>
            {labels[selected.status] ??
              "Checking build"}

            {" · "}

            {selected.progress}%
          </p>

          <progress
            className="w-full"

            aria-label="Build progress"

            max={100}

            value={selected.progress}
          />

          {selected.status ===
            "completed" && (
            <>
              <p>
                Check hosting separately.
                Opening a closed preview
                requests a fresh session.
              </p>

              <div
                className="flex flex-wrap gap-5"
              >
                <button
                  disabled={busy}

                  onClick={() =>
                    refresh(after)
                  }
                >
                  Check preview status
                </button>

                <button
                  className="rounded-xl bg-cyan-300 px-4 py-2 text-slate-950"

                  disabled={busy}

                  onClick={() =>
                    refresh(
                      after,
                      true
                    )
                  }
                >
                  Open or restart preview
                </button>
              </div>
            </>
          )}
        </>
      )}

      <p role="status">
        {busy
          ? "Checking…"
          : message}
      </p>
    </section>
  );
}

export default function WebsitePreviews() {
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
    <Panel
      key={user.uid}

      user={user}
    />
  ) : null;
}
