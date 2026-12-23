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

/* ==========================================
   STOCKAI-PRO
   CUSTOMER WEBSITE REVISION UPDATES
   ========================================== */

type Update = {
  id: string;

  job: string;

  title: string;

  test: boolean;

  round: number;

  remaining: number;

  at: number;

  state: string;

  ready: boolean;

  expired: boolean;
};

/* ==========================================
   CUSTOMER AUTHENTICATION
   ========================================== */

export default function RevisionUpdates() {
  const [user, setUser] =
    useState<User | null>(null);

  useEffect(() => {
    const auth =
      clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,
        setUser
      );
    }
  }, []);

  return user
    ? (
        <Updates
          key={user.uid}
          user={user}
        />
      )
    : null;
}

/* ==========================================
   CUSTOMER REVISION DASHBOARD
   ========================================== */

function Updates({
  user
}: {
  user: User;
}) {
  const [rows, setRows] =
    useState<Update[]>([]);

  const [message, say] =
    useState("");

  const [tick, refresh] =
    useState(0);

  /* ========================================
     AUTOMATIC CUSTOMER UPDATE MONITORING
     ======================================== */

  useEffect(() => {
    const controller =
      new AbortController();

    const {
      signal
    } = controller;

    let timer:
      ReturnType<typeof setTimeout>;

    async function load() {
      try {
        /* IDENTIFY EMAIL NOTIFICATION LINK */

        const id =
          new URLSearchParams(
            location.search
          ).get("revision");

        const suffix = id
          ? "?revision=" +
            encodeURIComponent(id)
          : "";

        const res = await fetch(
          "/api/portal/revision-updates" +
          suffix,

          {
            signal,

            cache: "no-store",

            headers: {
              Authorization:
                "Bearer " +
                await user.getIdToken()
            }
          }
        );

        if (!res.ok) {
          throw Error();
        }

        const data =
          await res.json();

        if (signal.aborted) {
          return;
        }

        setRows(data.rows);

        say(
          id && !data.rows.length
            ? "This version is unavailable. Check your latest previews below."
            : ""
        );

      } catch {
        if (!signal.aborted) {
          setRows([]);

          say(
            "Could not refresh revision updates."
          );
        }

      } finally {
        if (!signal.aborted) {
          timer = setTimeout(
            load,
            60000
          );
        }
      }
    }

    void load();

    return () => {
      controller.abort();

      clearTimeout(timer);
    };

  }, [
    user,
    tick
  ]);

  /* HIDE EMPTY DASHBOARD SECTION */

  if (
    !rows.length &&
    !message
  ) {
    return null;
  }

  /* ========================================
     DISPLAY COMPLETED WEBSITE REVISIONS
     ======================================== */

  return (
    <section
      className="
        mx-auto
        max-w-6xl
        space-y-3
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
        Website revisions
      </h2>

      {message && (
        <p role="status">
          {message}
        </p>
      )}

      {rows.map(r => (
        <article
          key={r.id}

          className="
            space-y-2
            rounded-xl
            border
            border-cyan-900
            bg-slate-950/90
            p-4
          "
        >
          {/* WEBSITE IDENTIFICATION */}

          <h3 className="font-bold">
            {r.test ? "Test · " : ""}

            {r.title}
          </h3>

          {/* REVISION DELIVERY DATE */}

          <p>
            Revision {r.round} delivered
            {" · "}

            {new Date(
              r.at
            ).toLocaleString("en-ZA")}
          </p>

          {/* REMAINING INCLUDED REVISIONS */}

          <p>
            {r.remaining}
            {" "}
            included revisions remaining
          </p>

          {/* CUSTOMER APPROVAL STATUS */}

          <p>
            {r.state === "approved"
              ? "Approved"

              : r.state === "changes_requested"
                ? "Further changes requested"

                : "Awaiting your review"}
          </p>

          {/* SECURE WEBSITE PREVIEW */}

          <Launch
            user={user}

            row={r}

            reload={() =>
              refresh(n => n + 1)
            }
          />
        </article>
      ))}

      <a
        className="
          text-cyan-200
          underline
        "

        href="/customer-portal"
      >
        View recent updates
      </a>
    </section>
  );
}

/* ==========================================
   SECURE REVISED WEBSITE LAUNCH
   ========================================== */

function Launch({
  user,
  row,
  reload
}: {
  user: User;

  row: Update;

  reload: () => void;
}) {
  const [busy, lock] =
    useState(false);

  const [notice, say] =
    useState("");

  const [link, prepare] =
    useState<{
      url: string;

      ticket: string;

      until: number;
    }>();

  /* ========================================
     EXPIRE UNUSED PREVIEW TICKETS
     ======================================== */

  useEffect(() => {
    if (!link) {
      return;
    }

    const timer = setTimeout(
      () => prepare(undefined),

      Math.max(
        0,

        link.until - Date.now()
      )
    );

    return () =>
      clearTimeout(timer);

  }, [link]);

  /* ========================================
     REQUEST UPDATED PREVIEW SESSION
     ======================================== */

  async function open() {
    lock(true);

    say("");

    prepare(undefined);

    try {
      const res = await fetch(
        "/api/portal/website-preview",

        {
          method: "POST",

          headers: {
            Authorization:
              "Bearer " +
              await user.getIdToken(),

            "Content-Type":
              "application/json"
          },

          body: JSON.stringify({
            action: "open",

            job: row.job
          })
        }
      );

      /* VERIFY CURRENT CUSTOMER IDENTITY */

      if (
        !res.ok ||

        clientAuth()?.currentUser?.uid !==
          user.uid
      ) {
        throw Error();
      }

      const data =
        await res.json();

      /* HANDLE WEBSITE STARTUP */

      if (
        data.state !== "ready"
      ) {
        say(
          data.state === "retry"
            ? "Please wait five seconds."

            : "Preview requested. Check again shortly."
        );

        reload();

        return;
      }

      /* ====================================
         VALIDATE SECURE PREVIEW ADDRESS
         ==================================== */

      const url =
        new URL(data.url);

      if (
        url.protocol !== "https:" ||

        url.pathname !== "/_open" ||

        !/^[a-f0-9]{40}\./.test(
          url.hostname
        ) ||

        !/^[a-f0-9]{64}$/.test(
          data.ticket
        )
      ) {
        throw Error();
      }

      /* CREATE TEMPORARY CUSTOMER TICKET */

      prepare({
        url: url.href,

        ticket: data.ticket,

        until: Math.min(
          Date.now() + 55000,

          data.expires
        )
      });

    } catch {
      say(
        "Could not prepare the preview. Please try again."
      );

    } finally {
      lock(false);
    }
  }

  /* ========================================
     OPEN AUTHORISED WEBSITE PREVIEW
     ======================================== */

  if (
    link &&
    row.ready
  ) {
    return (
      <form
        action={link.url}

        method="post"

        target="_blank"

        rel="noopener noreferrer"

        onSubmit={e => {
          if (
            Date.now() >= link.until ||

            clientAuth()?.currentUser?.uid !==
              user.uid
          ) {
            e.preventDefault();
          }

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

        <button
          className="
            text-cyan-200
            underline
          "
        >
          Open latest preview
        </button>

        <p className="text-sm">
          To approve or request changes,
          use the review controls in
          Website previews below.
        </p>
      </form>
    );
  }

  /* ========================================
     PREVIEW PREPARATION CONTROLS
     ======================================== */

  return (
    <div>
      {row.ready || row.expired ? (
        <button
          className="
            text-cyan-200
            underline
          "

          disabled={busy}

          onClick={open}
        >
          {busy
            ? "Preparing…"

            : row.expired
              ? "Restart preview"

              : "Prepare latest preview"}
        </button>

      ) : (
        <button onClick={reload}>
          Check preview availability
        </button>
      )}

      <p role="status">
        {notice}
      </p>
    </div>
  );
}
