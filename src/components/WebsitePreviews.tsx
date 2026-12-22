"use client";

import { useEffect, useRef, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { clientAuth } from "@/lib/clientAuth";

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

type Review = {
  state: "pending" | "approved" | "changes_requested";
  used: number;
  limit: number;
  test: boolean;
  notes?: string;
};

const labels: Record<string, string> = {
  queued: "Waiting in the queue",
  running: "Building your website",
  held: "On hold",
  failed: "Build interrupted",
  completed: "Website packaged",
  verifying: "Checking the package",
  verified: "Waiting for a hosting worker",
  starting: "Starting your preview",
  waiting: "Waiting for the host",
  ready: "Preview available",
  expired: "Preview closed. Request another session.",
  verification_failed: "Package needs review",
  hosting_failed: "Hosting needs review",
  retry: "Please wait five seconds before opening again."
};

async function api(
  user: User,
  path: string,
  body?: object
) {
  const token = await user.getIdToken();

  if (clientAuth()?.currentUser?.uid !== user.uid) {
    throw Error("Sign in again.");
  }

  const res = await fetch(
    "/api/portal/website-" + path,
    {
      method: body ? "POST" : "GET",

      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json"
      },

      body: body
        ? JSON.stringify(body)
        : undefined,

      cache: "no-store",

      signal: AbortSignal.timeout(15000)
    }
  );

  const data = await res.json();

  if (clientAuth()?.currentUser?.uid !== user.uid) {
    throw Error("Sign in again.");
  }

  if (!res.ok) {
    throw Error(
      data.error ||
      (
        res.status === 404
          ? "Awaiting deployment or access approval."
          : "Could not complete the request."
      )
    );
  }

  return data;
}

/* ==========================================
   CUSTOMER WEBSITE REVIEW
   ========================================== */

function ReviewPanel({
  user,
  project
}: {
  user: User;
  project: Project;
}) {
  const job = project.job;

  const [review, setReview] =
    useState<Review>();

  const [session, setSession] =
    useState("");

  const [notes, edit] =
    useState("");

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  const [launch, prepare] =
    useState<{
      url: string;
      ticket: string;
      id: string;
    }>();

  const active = useRef(false);

  async function run(
    action:
      | "open"
      | "status"
      | "approve"
      | "request_changes"
  ) {
    if (active.current) return;

    const changes =
      action === "request_changes";

    if (
      (changes || action === "approve") &&
      !window.confirm(
        (
          changes
            ? "Submit these changes for "
            : "Approve the preview for "
        ) +
        project.title +
        "? This decision is final for this version."
      )
    ) {
      return;
    }

    active.current = true;

    lock(true);
    say("");

    try {
      /* PREPARE SECURE PREVIEW */

      if (action === "open") {
        prepare(undefined);

        const data = await api(
          user,
          "preview",
          {
            job,
            action
          }
        );

        if (data.state !== "ready") {
          return say(
            labels[data.state] ||
            "Preview unavailable."
          );
        }

        const url = new URL(data.url);

        const id =
          url.hostname.split(".")[0];

        if (
          url.protocol !== "https:" ||
          url.pathname !== "/_open" ||
          !/^[a-f0-9]{40}$/.test(id) ||
          !/^[a-f0-9]{64}$/.test(data.ticket)
        ) {
          throw Error("Invalid preview link.");
        }

        prepare({
          url: url.href,
          ticket: data.ticket,
          id
        });

        return;
      }

      /* READ OR SUBMIT CUSTOMER DECISION */

      const result: Review = await api(
        user,
        "review",
        {
          job,
          action,
          session,

          notes: changes
            ? notes.trim()
            : ""
        }
      );

      if (result.test !== project.test) {
        throw Error(
          "Refresh the project list."
        );
      }

      setReview(result);

      if (result.state !== "pending") {
        edit("");
      }
    } catch (e) {
      say(
        (
          e instanceof Error
            ? e.message
            : "Request failed."
        ) +
        " Check review status before retrying."
      );
    } finally {
      active.current = false;
      lock(false);
    }
  }

  return (
    <div
      className="
        space-y-4
        rounded-xl
        border
        border-slate-700
        p-4
      "
    >
      <h3
        className="font-bold text-cyan-200"
      >
        {project.test
          ? "Test preview"
          : "Website preview"}

        {" · "}

        {project.title}
      </h3>

      <p>
        Opening a closed preview requests
        a fresh session.
      </p>

      <div
        className="flex flex-wrap gap-5"
      >
        <button
          disabled={busy}
          onClick={() => run("open")}
        >
          Prepare or restart preview
        </button>

        <button
          disabled={busy}
          onClick={() => run("status")}
        >
          Check review status
        </button>
      </div>

      {/* SECURE PREVIEW LAUNCH */}

      {launch && (
        <form
          method="post"
          action={launch.url}
          target="_blank"
          rel="noopener noreferrer"

          onSubmit={event => {
            if (
              clientAuth()?.currentUser?.uid !==
              user.uid
            ) {
              event.preventDefault();
              return;
            }

            setSession(launch.id);

            window.setTimeout(
              () => prepare(undefined),
              0
            );

            void run("status");
          }}
        >
          <input
            type="hidden"
            name="ticket"
            value={launch.ticket}
          />

          <button
            disabled={busy}

            className="
              rounded-xl
              bg-cyan-300
              px-4
              py-2
              text-slate-950
            "
          >
            Open preview in a new tab
          </button>

          <p>
            Open promptly. If the link
            expires, prepare it again.
          </p>
        </form>
      )}

      {/* REVISION ALLOWANCE */}

      {review && (
        <p>
          Included revisions used
          {" · "}
          {review.used} of {review.limit}
        </p>
      )}

      {/* APPROVED WEBSITE */}

      {review?.state === "approved" && (
        <p>
          Approved. Publication is separate.
        </p>
      )}

      {/* EXISTING REVISION REQUEST */}

      {review?.state ===
        "changes_requested" && (
        <div>
          <p>Changes requested</p>

          <p
            className="
              whitespace-pre-wrap
              break-words
            "
          >
            {review.notes}
          </p>
        </div>
      )}

      {/* CUSTOMER DECISION CONTROLS */}

      {review?.state === "pending" && (
        !session ? (
          <p>
            Open the preview to review
            this version.
          </p>
        ) : (
          <fieldset
            disabled={busy || !!launch}
            className="space-y-4"
          >
            <legend>
              Review the website in the
              other tab before deciding.
            </legend>

            {review.used < review.limit ? (
              <>
                <label>
                  Requested changes

                  <textarea
                    className="
                      block
                      w-full
                      rounded-lg
                      bg-slate-900
                      p-3
                    "

                    rows={5}
                    maxLength={3000}
                    value={notes}

                    onChange={e =>
                      edit(e.target.value)
                    }
                  />
                </label>

                <button
                  disabled={!notes.trim()}

                  onClick={() =>
                    run("request_changes")
                  }
                >
                  Submit changes
                  {" "}
                  ({notes.length}/3000)
                </button>
              </>
            ) : (
              <p>
                No included revisions remain.
                Contact support for changes.
              </p>
            )}

            <p>
              Approval records your decision.
              It does not publish the site
              or charge you.
            </p>

            <button
              disabled={!!notes.trim()}

              onClick={() =>
                run("approve")
              }

              className="
                rounded-xl
                bg-cyan-300
                px-4
                py-2
                text-slate-950
                disabled:opacity-50
              "
            >
              Approve this version
            </button>
          </fieldset>
        )
      )}

      <p role="status">
        {busy
          ? "Checking…"
          : message}
      </p>
    </div>
  );
}

/* ==========================================
   WEBSITE BUILD MANAGEMENT
   ========================================== */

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

  /* REFRESH BUILD AND HOSTING STATUS */

  async function refresh(
    cursor: string
  ) {
    if (busy) return;

    lock(true);

    try {
      const data: Page = await api(
        user,

        "projects?after=" +
        encodeURIComponent(cursor)
      );

      const project =
        data.projects.find(
          p => p.job === job
        ) ?? data.projects[0];

      show(data);

      move(cursor);

      choose(project?.job ?? "");

      if (!project) {
        return say("");
      }

      let state = project.status;

      let end = "";

      if (state === "completed") {
        const preview = await api(
          user,
          "preview",
          {
            job: project.job,
            action: "status"
          }
        );

        state = preview.state;

        if (state === "ready") {
          end =
            " · Closes " +
            new Date(
              preview.expires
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
        labels[state] ||
        "Status unavailable";

      say(label + end);

      /* CUSTOMER BROWSER NOTIFICATIONS */

      if (
        alerts &&
        last.current.get(project.job) !==
          state + end &&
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
            state + end
          );
        } catch {
          enable(false);

          note(
            "Browser alerts unavailable. Updates still appear here."
          );
        }
      }
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Could not refresh. Try again."
      );
    } finally {
      lock(false);
    }
  }

  /* AUTOMATIC STATUS REFRESH */

  useEffect(() => {
    if (busy || !selected) {
      return;
    }

    const check = () => {
      if (!document.hidden || alerts) {
        void refresh(after);
      }
    };

    const resume = () => {
      if (!document.hidden) {
        check();
      }
    };

    const timer =
      window.setTimeout(
        check,
        60000
      );

    document.addEventListener(
      "visibilitychange",
      resume
    );

    return () => {
      window.clearTimeout(timer);

      document.removeEventListener(
        "visibilitychange",
        resume
      );
    };
  });

  /* BROWSER ALERT PERMISSIONS */

  async function toggle() {
    if (alerts) {
      enable(false);
      note("");
      return;
    }

    try {
      if (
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
      className="
        glass-panel
        mx-auto
        my-4
        max-w-6xl
        space-y-4
        p-6
        print:hidden
      "
    >
      <h2
        className="
          text-xl
          font-semibold
          text-cyan-200
        "
      >
        Website builds and previews
      </h2>

      {/* PROJECT PAGINATION */}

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
            No website builds on this page.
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

          {/* PROJECT SELECTOR */}

          <label>
            Project

            <select
              className="
                block
                w-full
                bg-slate-900
                p-3
              "

              disabled={busy}

              value={job}

              onChange={e => {
                choose(e.target.value);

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

          {/* BUILD PROGRESS */}

          <p>
            {labels[selected.status] ||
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

          {/* COMPLETED WEBSITE PREVIEW */}

          {selected.status ===
            "completed" && (
            <>
              <button
                disabled={busy}

                onClick={() =>
                  refresh(after)
                }
              >
                Check preview status
              </button>

              <ReviewPanel
                key={job}
                user={user}
                project={selected}
              />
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

/* ==========================================
   AUTHENTICATED CUSTOMER COMPONENT
   ========================================== */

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
