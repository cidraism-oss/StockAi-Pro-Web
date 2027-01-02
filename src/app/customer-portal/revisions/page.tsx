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

import {
  websiteRequest
} from "@/lib/portalWebsiteRequest";

import {
  revisionPages
} from "@/lib/revisionPages";

/* ==========================================
   STOCKAI-PRO CUSTOMER PORTAL
   WEBSITE REVISION MANAGEMENT
   ========================================== */

export default function Revisions() {
  const [
    user,
    set
  ] = useState<User | null>(null);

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
  ) : (
    <p>
      Sign in to manage revisions.
    </p>
  );
}

/* ==========================================
   CUSTOMER PROJECT TYPE
   ========================================== */

type Project = {
  id: string;

  title: string;

  test: boolean;

  status: string;
};

/* ==========================================
   REVISION MANAGEMENT PANEL
   ========================================== */

function Panel({
  user
}: {
  user: User;
}) {
  const [
    items,
    list
  ] = useState<Project[]>([]);

  const [
    project,
    pick
  ] = useState("");

  const [
    pages,
    write
  ] = useState("");

  const [
    note,
    edit
  ] = useState("");

  const [
    key,
    save
  ] = useState("");

  const [
    state,
    show
  ] = useState("");

  const [
    message,
    say
  ] = useState("");

  const [
    busy,
    lock
  ] = useState(false);

  /* ========================================
     PROCESS CUSTOMER ACTIONS
     ======================================== */

  async function run(
    action: string
  ) {
    lock(true);

    say("");

    try {
      /* ====================================
         LOAD CUSTOMER PROJECTS
         ==================================== */

      if (action === "load") {
        const data =
          await websiteRequest(
            user,

            ""
          );

        const rows =
          data.projects.filter(
            (p: Project) =>
              !p.test &&

              p.status === "paid" &&

              /^project-[a-f0-9]{64}$/.test(
                p.id
              )
          );

        list(rows);

        pick("");

        show("");

        write("");

        edit("");

        save("");

        if (!rows.length) {
          say(
            "No paid projects found."
          );
        }

        return;
      }

      /* ====================================
         PREPARE REVISION REQUEST
         ==================================== */

      const body = {
        action,

        project,

        key,

        confirmed:
          action === "submit" ||
          action === "cancel",

        ...(
          [
            "quote",
            "submit"
          ].includes(action)

            ? {
                pages:
                  revisionPages(pages),

                note
              }

            : {}
        )
      };

      /* ====================================
         SEND AUTHENTICATED REQUEST
         ==================================== */

      const res = await fetch(
        "/api/portal/revisions",

        {
          method: "POST",

          cache: "no-store",

          redirect: "error",

          headers: {
            Authorization:
              "Bearer " +
              await user.getIdToken(),

            "Content-Type":
              "application/json"
          },

          body:
            JSON.stringify(body),

          signal:
            AbortSignal.timeout(15000)
        }
      );

      const d = await res.json();

      if (!res.ok) {
        throw Error(
          d.message
        );
      }

      show(d.state);

      save(
        d.key ?? ""
      );

      /* ====================================
         DISPLAY CUSTOMER QUOTATION
         ==================================== */

      if (
        d.quote &&

        d.state !== "cancelled"
      ) {
        write(
          d.quote.pages.join(", ")
        );

        edit(
          d.quote.note
        );

        say(
          "R" +

          (
            d.quote.totalCents / 100
          ).toFixed(2) +

          " · " +

          d.state +

          ". No payment taken."
        );
      } else {
        say(
          d.state === "cancelled"

            ? "Request cancelled."

            : "Approved pages 1–" +
              d.count
        );
      }
    } catch (e) {
      show("");

      save("");

      say(
        e instanceof Error

          ? e.message

          : "Refresh status."
      );
    } finally {
      lock(false);
    }
  }

  /* ========================================
     CUSTOMER INTERFACE
     ======================================== */

  const input =
    "block w-full rounded bg-slate-800 p-3";

  return (
    <section
      className="
        glass-panel
        mx-auto
        max-w-2xl
        space-y-4
        p-6
      "
    >
      <h1>
        Request post-launch website changes
      </h1>

      <p>
        R25 per page. A request does not
        charge you or change your website.
      </p>

      <fieldset
        disabled={busy}
        className="space-y-4"
      >
        {/* CUSTOMER PROJECT SELECTION */}

        <button
          onClick={() => run("load")}
        >
          Load paid projects
        </button>

        {!!items.length && (
          <select
            aria-label="Project"
            className={input}
            value={project}
            onChange={e => {
              pick(e.target.value);

              show("");

              save("");

              say("");

              write("");

              edit("");
            }}
          >
            <option value="">
              Choose a website
            </option>

            {items.map(p => (
              <option
                key={p.id}
                value={p.id}
              >
                {p.title}

                {" · "}

                {p.id.slice(-8)}
              </option>
            ))}
          </select>
        )}

        {/* REQUEST STATUS */}

        {project && (
          <button
            onClick={() => run("status")}
          >
            Check current request
          </button>
        )}

        {/* CUSTOMER CHANGE INSTRUCTIONS */}

        {state && (
          <>
            <label className="block">
              Page numbers, separated by commas

              <input
                className={input}
                value={pages}
                readOnly={
                  state === "requested"
                }
                onChange={e => {
                  write(e.target.value);

                  show("editing");

                  say("");
                }}
              />
            </label>

            <label className="block">
              Changes required. Leave out
              passwords and private data.

              <textarea
                className={input}
                maxLength={600}
                value={note}
                readOnly={
                  state === "requested"
                }
                onChange={e => {
                  edit(e.target.value);

                  show("editing");

                  say("");
                }}
              />
            </label>

            {/* REVISION ACTIONS */}

            {state === "requested" ? (
              <button
                onClick={() => run("cancel")}
              >
                Cancel unpaid request
              </button>
            ) : state === "quoted" ? (
              <button
                onClick={() => run("submit")}
              >
                Confirm request without payment
              </button>
            ) : (
              <button
                onClick={() => run("quote")}
              >
                Review estimate
              </button>
            )}
          </>
        )}
      </fieldset>

      {/* CUSTOMER STATUS FEEDBACK */}

      <p role="status">
        {busy
          ? "Checking…"
          : message}
      </p>
    </section>
  );
}
