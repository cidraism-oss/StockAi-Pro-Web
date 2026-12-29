"use client";

import {
  useEffect,
  useState
} from "react";

import type {
  User
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

/* ==========================================
   STOCKAI CORE
   CUSTOMER WEBSITE PREVIEW INTERFACE
   ========================================== */

const button =
  "rounded bg-cyan-300 px-4 py-2 text-black disabled:opacity-50";

/* ==========================================
   WEBSITE GENERATION STATUS MESSAGES
   ========================================== */

const labels: Record<string, string> = {
  new:
    "Check the scope above. Creating a preview does not take payment.",

  reserved:
    "Your request was saved. Resume it to start generation.",

  queued:
    "Your website is in the build queue.",

  running:
    "Building and testing your website.",

  retrying:
    "The engine has scheduled another attempt.",

  preparing:
    "Preparing your private preview.",

  ready:
    "Your preview is ready.",

  expired:
    "Your viewing session ended. Reopen the preview to continue.",

  ended:
    "Your preview period has ended. Contact support for assistance.",

  review:
    "This preview needs attention. Contact support with your brief reference."
};

/* ==========================================
   AUTOMATED REVISION STATUS MESSAGES
   ========================================== */

const stages: Record<string, string> = {
  submitted:
    "Request received. Waiting for the revision queue.",

  queued:
    "Your changes are queued.",

  verifying:
    "Checking the website version and your instructions.",

  verified:
    "Checks complete. Waiting for planning.",

  planning:
    "Planning the requested changes.",

  planned:
    "Preparing to update the website files.",

  generating:
    "Updating the website files.",

  generated:
    "Assembling your revised website.",

  assembled:
    "Waiting for quality checks.",

  checking:
    "Testing your revised website.",

  repairing:
    "Correcting a test failure before retesting.",

  quality_passed:
    "Quality checks passed. Preparing the updated preview.",

  held:
    "Your request needs attention. Contact support with your brief reference.",

  blocked:
    "This request was blocked by the content rules. Contact support for review.",

  limit_reached:
    "No included revision rounds remain.",

  approved:
    "This preview has been approved."
};

/* ==========================================
   WEBSITE PREVIEW TYPES
   ========================================== */

type Status = {
  state: string;
  progress: number;
  stage?: string;
  used?: number;
  limit?: number;
  expires?: number;
};

type Props = {
  user: User;
  id: string;
  version: number;
  digest: string;

  call: (
    user: User,
    path: string,
    body?: object
  ) => Promise<any>;
};

/* ==========================================
   CUSTOMER WEBSITE PREVIEW COMPONENT
   ========================================== */

export default function Preview({
  user,
  id,
  version,
  digest,
  call
}: Props) {
  const [status, setStatus] =
    useState<Status>();

  const [error, warn] =
    useState("");

  const [busy, lock] =
    useState(false);

  const [cycle, refresh] =
    useState(0);

  const [notes, write] =
    useState("");

  const [opened, remember] = useState<{
    session: string;
    round: number;
  }>();

  const [link, prepare] = useState<{
    url: string;
    ticket: string;
    until: number;
    round: number;
  }>();

  const {
    state,
    progress,
    stage,
    used,
    limit
  } = status ?? {};

  const start =
    state === "new" ||
    state === "reserved";

  const remaining =
    (limit ?? 0) - (used ?? 0);

  const pending =
    stage === "pending";

  const session =
    opened && opened.round === used
      ? opened.session
      : undefined;

  /* ========================================
     AUTOMATIC WEBSITE STATUS MONITORING
     ======================================== */

  useEffect(() => {
    let stopped = false;

    let timer: ReturnType<typeof setTimeout>;

    async function poll() {
      try {
        const data: Status = await call(
          user,

          "website-preview-status?id=" +
            encodeURIComponent(id)
        );

        if (stopped) return;

        if (
          data.stage &&
          data.stage !== "pending"
        ) {
          remember(undefined);
        }

        setStatus(data);

        prepare((old) =>
          old?.round === data.used &&
          data.state === "ready"
            ? old
            : undefined
        );

        const working =
          data.stage &&

          ![
            "pending",
            "held",
            "blocked",
            "limit_reached",
            "approved"
          ].includes(data.stage);

        if (
          working ||

          [
            "queued",
            "running",
            "preparing",
            "retrying"
          ].includes(data.state)
        ) {
          timer = setTimeout(
            poll,
            8000
          );
        } else if (
          data.state === "ready" &&
          data.expires
        ) {
          timer = setTimeout(
            poll,

            Math.max(
              1000,
              data.expires - Date.now() + 500
            )
          );
        }
      } catch {
        if (!stopped) {
          setStatus(undefined);

          prepare(undefined);

          warn(
            "Could not check the preview. Refresh its status or review your quote."
          );
        }
      }
    }

    void poll();

    return () => {
      stopped = true;

      clearTimeout(timer);
    };
  }, [
    user,
    id,
    cycle,
    call
  ]);

  /* ========================================
     REMOVE EXPIRED PREVIEW TICKETS
     ======================================== */

  useEffect(() => {
    if (!link) return;

    const timer = setTimeout(
      () => prepare(undefined),

      Math.max(
        0,
        link.until - Date.now()
      )
    );

    return () => clearTimeout(timer);
  }, [link]);

  /* ========================================
     MANUAL STATUS REFRESH
     ======================================== */

  function reload() {
    prepare(undefined);

    warn("");

    refresh((n) => n + 1);
  }

  /* ========================================
     CREATE OR OPEN CUSTOMER PREVIEW
     ======================================== */

  async function request() {
    if (busy) return;

    lock(true);

    warn("");

    try {
      if (start) {
        await call(
          user,

          "website-preview-request",

          {
            id,
            version,
            digest,
            confirm: true
          }
        );

        setStatus(undefined);

        return reload();
      }

      const at = Date.now();

      const data = await call(
        user,

        "website-preview",

        {
          job: id,
          action: "open"
        }
      );

      if (data.state === "retry") {
        return warn(
          "Wait five seconds before requesting another link."
        );
      }

      if (
        data.state !== "ready" ||
        used === undefined
      ) {
        return reload();
      }

      /* Verify secure preview address */

      const url = new URL(data.url);

      if (
        url.protocol !== "https:" ||

        url.pathname !== "/_open" ||

        url.username ||

        url.password ||

        url.search ||

        url.hash ||

        url.port ||

        !/^[a-f0-9]{40}\./.test(
          url.hostname
        ) ||

        !/^[a-f0-9]{64}$/.test(
          data.ticket
        ) ||

        !Number.isSafeInteger(
          data.expires
        )
      ) {
        throw Error(
          "Invalid preview link."
        );
      }

      const until = Math.min(
        at + 55000,
        data.expires
      );

      if (until <= Date.now()) {
        return reload();
      }

      prepare({
        url: url.href,

        ticket: data.ticket,

        until,

        round: used
      });
    } catch (e) {
      warn(
        e instanceof Error
          ? e.message
          : "Refresh your preview status."
      );
    } finally {
      lock(false);
    }
  }

  /* ========================================
     SUBMIT CUSTOMER REVISION REQUEST
     ======================================== */

  async function submit() {
    if (
      busy ||

      !session ||

      !notes.trim() ||

      !pending ||

      remaining < 1
    ) {
      return;
    }

    lock(true);

    warn("");

    try {
      const result = await call(
        user,

        "website-review",

        {
          job: id,

          action: "request_changes",

          session,

          notes: notes.trim()
        }
      );

      if (
        result.state !== "changes_requested"
      ) {
        throw Error(
          "Check your request status."
        );
      }

      write("");

      remember(undefined);

      setStatus(
        (old) =>
          old && {
            ...old,

            stage: "submitted"
          }
      );

      reload();
    } catch (e) {
      warn(
        e instanceof Error
          ? e.message
          : "Check your request status before retrying."
      );
    } finally {
      lock(false);
    }
  }

  /* ========================================
     CUSTOMER WEBSITE PREVIEW DASHBOARD
     ======================================== */

  return (
    <section className="space-y-4 rounded-xl border border-cyan-800 bg-slate-950/90 p-5">
      <h3 className="text-xl font-semibold text-cyan-200">
        Private website preview
      </h3>

      {/* Current website and revision status */}

      <div
        role="status"
        className="space-y-2"
      >
        <p>
          {state
            ? labels[state]
            : error
              ? ""
              : "Checking preview…"}
        </p>

        {stage && stages[stage] && (
          <p className="text-cyan-200">
            {stages[stage]}
          </p>
        )}

        {busy && (
          <p>
            Processing your request…
          </p>
        )}

        {error && (
          <p className="text-amber-200">
            {error}
          </p>
        )}
      </div>

      {/* Actual engine generation progress */}

      {state &&
        [
          "queued",
          "running",
          "retrying",
          "preparing",
          "ready"
        ].includes(state) &&
        (!stage || pending) && (
          <label className="block">
            Website generation · {progress}%

            <progress
              className="mt-2 block w-full accent-cyan-300"
              value={progress}
              max={100}
            />
          </label>
        )}

      {start && (
        <p>
          Preview access lasts up to 24 hours
          from reservation. Each session lasts
          up to 30 minutes.
        </p>
      )}

      {/* Customer revision allowance */}

      {used !== undefined &&
        limit !== undefined && (
          <div className="rounded-lg bg-slate-900 p-3">
            <p>
              {used
                ? "Delivered revision " + used
                : "Original preview"}
            </p>

            <strong>
              {remaining} of {limit} included
              revision rounds remaining
            </strong>
          </div>
        )}

      {/* Secure website preview opening */}

      {link &&
      link.round === used &&
      state === "ready" ? (
        <form
          method="post"

          action={link.url}

          target="_blank"

          rel="noopener noreferrer"

          onSubmit={(e) => {
            if (
              Date.now() >= link.until ||

              clientAuth()?.currentUser?.uid !==
                user.uid
            ) {
              e.preventDefault();

              return reload();
            }

            remember({
              session: new URL(
                link.url
              ).hostname.split(".")[0],

              round: link.round
            });

            setTimeout(
              () => prepare(undefined),
              0
            );
          }}
        >
          <input
            type="hidden"

            name="ticket"

            value={link.ticket}
          />

          <button className={button}>
            Open current preview in a new tab
          </button>
        </form>
      ) : (
        (
          start ||
          state === "ready" ||
          state === "expired"
        ) && (
          <button
            type="button"

            className={button}

            disabled={busy}

            onClick={request}
          >
            {state === "new"
              ? "Create my preview"

              : state === "reserved"
                ? "Resume my request"

                : state === "expired"
                  ? "Reopen preview"

                  : "Prepare secure link"}
          </button>
        )
      )}

      {/* Customer revision request form */}

      {pending &&
        state === "ready" &&
        remaining > 0 && (
          <form
            className="space-y-3 border-t border-cyan-900 pt-4"

            onSubmit={(e) => {
              e.preventDefault();

              void submit();
            }}
          >
            <h4 className="font-semibold">
              Request changes
            </h4>

            <p>
              Include all changes for this
              round in one request. A round
              counts only when we deliver
              the updated preview.
            </p>

            {!session && (
              <p className="text-cyan-200">
                Open the current preview above,
                then return here to submit changes.
              </p>
            )}

            <label className="block">
              What should we change?

              <textarea
                className="mt-2 block w-full rounded bg-slate-800 p-3"

                rows={5}

                placeholder="On the homepage, move the contact button above the services section."

                required

                maxLength={3000}

                disabled={busy}

                value={notes}

                onChange={(e) =>
                  write(e.target.value)
                }
              />
            </label>

            <p className="text-sm text-slate-300">
              {notes.length} / 3000 characters
            </p>

            <button
              className={button}

              disabled={
                busy ||
                !session ||
                !notes.trim()
              }
            >
              Submit changes
            </button>
          </form>
        )}

      {/* Revision allowance exhausted */}

      {pending &&
        remaining === 0 && (
          <p>
            All included revision rounds
            have been delivered.
          </p>
        )}

      {/* Manual refresh */}

      <button
        type="button"

        className="block text-cyan-200 underline"

        disabled={busy}

        onClick={reload}
      >
        Refresh preview status
      </button>

      {/* Customer support reference */}

      {(
        state === "review" ||
        state === "ended" ||
        stage === "held" ||
        stage === "blocked"
      ) && (
        <p className="break-all">
          Brief reference · {id}
        </p>
      )}
    </section>
  );
}
