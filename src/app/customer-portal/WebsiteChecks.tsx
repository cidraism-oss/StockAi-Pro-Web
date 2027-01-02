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
  revisionPages,
  estimateLabel
} from "@/lib/revisionPages";

/* ==========================================
   STOCKAI-PRO CUSTOMER PORTAL
   WEBSITE MANAGEMENT CHECKS
   ========================================== */

const labels: Record<string, string> = {
  awaiting_details:
    "Complete your registrant details below.",

  processing:
    "Submission in progress. Do not submit again.",

  registered:
    "Registered. Check DNS and hosting separately.",

  paused:
    "Registration is paused. Check again later.",

  review:
    "Contact support before proceeding. Do not pay again."
};

type Choice = {
  id: string;
  title: string;
};

/* ==========================================
   CUSTOMER AUTHENTICATION
   ========================================== */

export default function WebsiteChecks() {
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
    <div
      key={user.uid}
      className="
        mx-auto
        grid
        max-w-6xl
        gap-4
        p-4
        md:grid-cols-2
        print:hidden
      "
    >
      <Check
        user={user}
        domain={false}
      />

      <Check
        user={user}
        domain
      />
    </div>
  ) : null;
}

/* ==========================================
   WEBSITE MANAGEMENT PANEL
   ========================================== */

function Check({
  user,
  domain
}: {
  user: User;
  domain: boolean;
}) {
  const [
    items,
    list
  ] = useState<Choice[]>([]);

  const [
    id,
    pick
  ] = useState("");

  const [
    text,
    write
  ] = useState("");

  const [
    busy,
    lock
  ] = useState(false);

  const [
    message,
    say
  ] = useState("");

  /* ========================================
     LOAD CUSTOMER RECORDS
     ======================================== */

  async function run(
    load: boolean
  ) {
    lock(true);

    say("");

    try {
      if (load) {
        list([]);

        pick("");

        write("");

        const data =
          await websiteRequest(
            user,

            domain
              ? "/domain-registration"
              : ""
          );

        const options: Choice[] =
          domain
            ? data.rows.map(
                (r: {
                  id: string;
                  host: string;
                }) => ({
                  id: r.id,

                  title: r.host
                })
              )

            : data.projects.filter(
                (p: {
                  id: string;
                  test: boolean;
                  status: string;
                }) =>
                  !p.test &&

                  p.status === "paid" &&

                  /^project-[a-f0-9]{64}$/.test(
                    p.id
                  )
              );

        list(options);

        if (!options.length) {
          say(
            "No matching records found."
          );
        }

      /* ====================================
         CHECK DOMAIN REGISTRATION
         ==================================== */

      } else if (domain) {
        const d =
          await websiteRequest(
            user,

            "/domain-registration/check",

            {
              job: id
            }
          );

        if (
          d.job !== id ||

          !Object.hasOwn(
            labels,
            d.status
          )
        ) {
          throw Error(
            "Refresh your domains."
          );
        }

        say(
          d.host +

          " — " +

          labels[d.status]
        );

      /* ====================================
         CALCULATE REVISION ESTIMATE
         ==================================== */

      } else {
        const pages =
          revisionPages(text);

        const d =
          await websiteRequest(
            user,

            "/website-revision-estimate",

            {
              project: id,

              pages
            }
          );

        say(
          estimateLabel(
            d,
            id,
            pages
          )
        );
      }
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Please retry."
      );
    } finally {
      lock(false);
    }
  }

  const title =
    domain
      ? "Domain registration status"
      : "Post-launch revision estimate";

  /* ========================================
     CUSTOMER MANAGEMENT INTERFACE
     ======================================== */

  return (
    <details
      className="
        rounded-xl
        border
        border-cyan-900
        bg-slate-950
        p-5
        text-white
      "
    >
      <summary
        className="
          cursor-pointer
          text-cyan-200
        "
      >
        {title}
      </summary>

      <fieldset
        disabled={busy}
        className="mt-4 space-y-3"
      >
        {/* LOAD CUSTOMER PROJECTS */}

        <button
          type="button"
          onClick={() => run(true)}
        >
          {domain
            ? "Load domains"
            : "Load paid projects"}
        </button>

        {/* SELECT PROJECT OR DOMAIN */}

        {!!items.length && (
          <select
            aria-label={title}
            className="
              block
              w-full
              bg-slate-800
              p-2
            "
            value={id}
            onChange={e => {
              pick(e.target.value);

              say("");

              write("");
            }}
          >
            <option value="">
              Choose a record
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

        {/* WEBSITE REVISION PAGE SELECTION */}

        {id && !domain && (
          <label className="block">
            Enter page numbers in approved order.
            R25 per page.

            <input
              className="
                block
                w-full
                bg-slate-800
                p-2
              "
              placeholder="1, 3, 4"
              value={text}
              maxLength={500}
              onChange={e => {
                write(e.target.value);

                say("");
              }}
            />
          </label>
        )}

        {/* REQUEST SERVER VERIFICATION */}

        {id && (
          <button
            type="button"
            className="
              rounded
              bg-cyan-800
              px-4
              py-2
            "
            onClick={() => run(false)}
          >
            {domain
              ? "Check status"
              : "Calculate estimate"}
          </button>
        )}
      </fieldset>

      {/* DISPLAY CUSTOMER FEEDBACK */}

      <p role="status">
        {busy
          ? "Checking…"
          : message}
      </p>
    </details>
  );
}
