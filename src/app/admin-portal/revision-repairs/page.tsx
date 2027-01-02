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
   STOCKAI-PRO SUPER ADMIN
   AUTOMATED REPAIR APPROVAL CENTRE
   ========================================== */

type Row = {
  key: string;

  project: string;

  path: string;

  types: string[];

  digest: string;

  checkedAt: number;

  expected: string;
};

/* ==========================================
   AUTHORISED ACCOUNT SESSION
   ========================================== */

export default function Repairs() {
  const [
    user,

    set
  ] = useState<User | null>(null);

  useEffect(() => {
    const auth =
      clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,

        set
      );
    }
  }, []);

  return user ? (
    <Inbox
      key={user.uid}
      user={user}
    />
  ) : (
    <p>
      Sign in as the platform owner.
    </p>
  );
}

/* ==========================================
   REPAIR APPROVAL INBOX
   ========================================== */

function Inbox({
  user
}: {
  user: User;
}) {
  const [
    rows,

    list
  ] = useState<Row[]>([]);

  const [
    next,

    more
  ] = useState<string | null>(null);

  const [
    busy,

    lock
  ] = useState(false);

  const [
    message,

    say
  ] = useState("");

  /* ========================================
     PROCESS ADMINISTRATOR ACTION
     ======================================== */

  async function run(
    action: string,

    row?: Row,

    cursor?: string
  ) {
    if (
      busy ||

      (
        row &&

        !window.confirm(
          (
            action === "approve"

              ? "Stage for preview"

              : "Reject repair"
          ) +

          " · " +

          row.path
        )
      )
    ) {
      return;
    }

    lock(true);

    say("");

    try {
      const token =
        await user.getIdToken();

      if (
        clientAuth()?.currentUser !== user
      ) {
        throw Error();
      }

      /* ====================================
         SEND AUTHENTICATED ADMIN REQUEST
         ==================================== */

      const res = await fetch(
        "/api/admin/revision-repairs",

        {
          method:
            "POST",

          cache:
            "no-store",

          redirect:
            "error",

          headers: {
            Authorization:
              "Bearer " + token,

            "Content-Type":
              "application/json"
          },

          body:
            JSON.stringify({
              action,

              key:
                row?.key ?? cursor,

              expected:
                row?.expected,

              confirmed:
                !!row
            })
        }
      );

      const data =
        await res.json();

      if (
        clientAuth()?.currentUser !== user
      ) {
        throw Error();
      }

      if (!res.ok) {
        say(data.error);

        return;
      }

      /* ====================================
         UPDATE REPAIR APPROVAL LIST
         ==================================== */

      if (row) {
        list(
          old =>
            old.filter(
              r =>
                r.key !== row.key
            )
        );

        say(
          data.state === "staged"

            ? "Staged for preview. Live website unchanged."

            : "Repair rejected."
        );
      } else {
        list(data.rows);

        more(data.next);

        if (!data.rows.length) {
          say(
            "No repairs awaiting review."
          );
        }
      }
    } catch {
      say(
        "Refresh before retrying."
      );
    } finally {
      lock(false);
    }
  }

  /* ========================================
     SUPER ADMIN INTERFACE
     ======================================== */

  return (
    <section
      className="
        glass-panel
        mx-auto
        max-w-4xl
        space-y-4
        p-6
      "
    >
      <h1>
        Website repair review
      </h1>

      <p>
        Approval prepares a preview package.
        It does not publish the changes.
      </p>

      <fieldset
        disabled={busy}
        className="space-y-4"
      >
        {/* LOAD PENDING REPAIRS */}

        <button
          onClick={() => run("list")}
        >
          Load or refresh repairs
        </button>

        {/* DISPLAY INDIVIDUAL REPAIR */}

        {rows.map(r => (
          <article
            key={r.key}
            className="
              space-y-3
              break-all
              rounded-xl
              border
              p-4
            "
          >
            <h2>
              {r.project}
            </h2>

            <p>
              {r.path}
            </p>

            {/* EXACT PROPOSED TYPE IMPORT */}

            <code>
              {
                "import type { " +

                r.types.join(", ") +

                ' } from "react";'
              }
            </code>

            {/* AUTOMATED TEST INFORMATION */}

            <p>
              Tested{" "}

              {
                new Date(
                  r.checkedAt
                ).toLocaleString()
              }
            </p>

            <p>
              Tested package · {r.digest}
            </p>

            {/* REPAIR APPROVAL */}

            <button
              onClick={() =>
                run(
                  "approve",

                  r
                )
              }
            >
              Approve for preview
            </button>

            {/* REPAIR REJECTION */}

            <button
              className="ml-5"
              onClick={() =>
                run(
                  "reject",

                  r
                )
              }
            >
              Reject repair
            </button>
          </article>
        ))}

        {/* ADDITIONAL REPAIR RECORDS */}

        {next && (
          <button
            onClick={() =>
              run(
                "list",

                undefined,

                next
              )
            }
          >
            Next page
          </button>
        )}
      </fieldset>

      <p role="status">
        {busy
          ? "Checking…"
          : message}
      </p>
    </section>
  );
}
