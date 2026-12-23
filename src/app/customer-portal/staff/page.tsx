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
   STOCKAI-PRO STAFF MANAGEMENT DASHBOARD
   ========================================== */

type Invite = {
  id: string;
  issued: number;
  sender: string;
  email: string;
  project: string;
  expires: number;
  grants: string[];
};

type Staff = {
  subject: string;
  email: string;
  active: boolean;
  version: number;
  grants: string[];
};

type Team = {
  approved: string[];
  staff: Staff[];
  pending: Invite[];
};

type Project = {
  id: string;
  title: string;
  test: boolean;
};

const button =
  "rounded-lg border border-cyan-500/50 px-3 py-2 text-cyan-100 disabled:opacity-50";

const card =
  "space-y-3 rounded-xl border border-slate-700 bg-slate-950/90 p-5";

const field =
  "w-full rounded-lg border border-slate-600 bg-slate-900 p-3";

/* ==========================================
   AUTHENTICATED CUSTOMER API
   ========================================== */

async function call(
  user: User,
  body?: object
) {
  const token =
    await user.getIdToken(true);

  if (
    clientAuth()?.currentUser?.uid !==
    user.uid
  ) {
    throw Error("Sign in again.");
  }

  const response = await fetch(
    body
      ? "/api/portal/production-access"
      : "/api/portal",

    {
      method:
        body ? "POST" : "GET",

      cache: "no-store",

      headers: {
        Authorization:
          "Bearer " + token,

        "Content-Type":
          "application/json"
      },

      body:
        body
          ? JSON.stringify(body)
          : undefined
    }
  );

  const result = await response.json();

  if (!response.ok) {
    throw Error(
      result.message ||
      "Complete your account registration first."
    );
  }

  return result;
}

/* ==========================================
   CUSTOMER AUTHENTICATION
   ========================================== */

export default function StaffPage() {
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

  if (!user?.emailVerified) {
    return (
      <div className={card}>
        <p>
          Sign in or register with the invited
          email address. Verify your email and
          complete your profile, then return
          to Staff access.
        </p>

        <a
          className="underline text-cyan-200"
          href="/signin"
        >
          Sign in or register
        </a>
      </div>
    );
  }

  return (
    <Dashboard
      key={user.uid}
      user={user}
    />
  );
}

/* ==========================================
   STAFF MANAGEMENT WORKSPACE
   ========================================== */

function Dashboard({
  user
}: {
  user: User;
}) {
  const [projects, setProjects] =
    useState<Project[]>([]);

  const [project, choose] =
    useState("");

  const [inbox, setInbox] =
    useState<Invite[]>([]);

  const [team, setTeam] =
    useState<Team>();

  const [edit, setEdit] =
    useState<Staff>();

  const [email, setEmail] =
    useState("");

  const [grants, setGrants] =
    useState<string[]>([]);

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  const [error, fail] =
    useState("");

  const [tick, reload] =
    useState(0);

  function clear() {
    setEdit(undefined);

    setEmail("");

    setGrants([]);
  }

  /* ========================================
     LOAD PROJECTS, STAFF AND INVITATIONS
     ======================================== */

  useEffect(() => {
    let current = true;

    fail("");

    setTeam(undefined);

    const report = (e: Error) => {
      if (current) {
        fail(e.message);
      }
    };

    call(user, {
      action: "inbox"
    })
      .then(result => {
        if (current) {
          setInbox(result.items);
        }
      })
      .catch(report);

    call(user)
      .then(result => {
        if (current) {
          setProjects(
            result.projects.filter(
              (p: Project) => !p.test
            )
          );
        }
      })
      .catch(report);

    if (project) {
      call(user, {
        action: "list",
        project
      })
        .then(result => {
          if (current) {
            setTeam(result);
          }
        })
        .catch(report);
    }

    return () => {
      current = false;
    };

  }, [
    user,
    project,
    tick
  ]);

  /* ========================================
     EXECUTE STAFF MANAGEMENT ACTION
     ======================================== */

  async function run(
    body: object
  ) {
    if (busy) return;

    lock(true);

    say("");

    fail("");

    try {
      const result = await call(
        user,
        {
          project,
          ...body
        }
      );

      say(result.message);

      clear();

      reload(n => n + 1);

    } catch (e) {
      fail(
        e instanceof Error
          ? e.message
          : "Request failed."
      );

    } finally {
      lock(false);
    }
  }

  /* ========================================
     GENERATE APPROVED PERMISSION OPTIONS
     ======================================== */

  const options = (
    team?.approved ?? []
  )
    .filter(
      module => module !== "auth"
    )
    .flatMap(module =>
      [
        "voice",
        "ai",
        "payments",
        "domain"
      ].includes(module)

        ? [
            module + ":read"
          ]

        : [
            module + ":read",
            module + ":write"
          ]
    );

  /* FINANCIAL PERMISSIONS */

  if (
    options.some(
      grant =>
        /^(ledger|reports|invoices|suppliers|costing|payroll|bank|tax|stock|currency|payments):/.test(
          grant
        )
    )
  ) {
    options.unshift("finance");
  }

  if (
    team?.approved.includes("payroll")
  ) {
    options.unshift("payroll");
  }

  /* ========================================
     DISPLAY MANAGEMENT DASHBOARD
     ======================================== */

  return (
    <main
      className="
        mx-auto
        max-w-5xl
        space-y-5
        px-5
        py-8
      "
    >
      <h1 className="text-3xl font-semibold">
        Staff access
      </h1>

      <p>{user.email}</p>

      <button
        className={button}

        disabled={busy}

        onClick={() => {
          clear();

          setInbox([]);

          reload(n => n + 1);
        }}
      >
        Refresh
      </button>

      <p
        role="status"
        className="text-cyan-200"
      >
        {message}
      </p>

      <p
        role="alert"
        className="text-amber-300"
      >
        {error}
      </p>

      {/* ==================================
          EMPLOYEE INVITATION INBOX
          ================================== */}

      <section className={card}>
        <h2 className="text-xl">
          Your invitations
        </h2>

        {!inbox.length && (
          <p>
            No invitations displayed.
          </p>
        )}

        {inbox.map(invite => (
          <div
            key={invite.id}

            className="
              space-y-2
              border-t
              border-slate-700
              pt-3
            "
          >
            <p>
              {invite.sender}
              {" · "}
              Project {invite.project}
            </p>

            <p>
              {invite.grants.join(", ")}
            </p>

            <p>
              Expires{" "}

              {new Date(
                invite.expires
              ).toLocaleString("en-ZA")}
            </p>

            {[
              "accept",
              "decline"
            ].map(action => (
              <button
                key={action}

                className={button}

                disabled={busy}

                onClick={() =>
                  run({
                    action,

                    id: invite.id,

                    issued: invite.issued
                  })
                }
              >
                {action === "accept"
                  ? "Accept"
                  : "Decline"}
              </button>
            ))}
          </div>
        ))}
      </section>

      {/* ==================================
          CUSTOMER PROJECT SELECTION
          ================================== */}

      <section className={card}>
        <h2 className="text-xl">
          Manage your team
        </h2>

        <p>
          Choose a registered production
          project with staff authentication
          enabled.
        </p>

        <select
          aria-label="Project"

          className={field}

          value={project}

          disabled={busy}

          onChange={e => {
            clear();

            setTeam(undefined);

            choose(e.target.value);

            say("");
          }}
        >
          <option value="">
            Select project
          </option>

          {projects.map(p => (
            <option
              key={p.id}
              value={p.id}
            >
              {p.title} · {p.id}
            </option>
          ))}
        </select>
      </section>

      {team && (
        <>
          {/* ==============================
              INVITE OR EDIT EMPLOYEE
              ============================== */}

          <section className={card}>
            <h2 className="text-xl">
              {edit
                ? "Edit access for " +
                  edit.email
                : "Invite an employee"}
            </h2>

            {!edit && (
              <input
                type="email"

                className={field}

                aria-label="Employee email"

                placeholder="Employee email"

                value={email}

                disabled={busy}

                onChange={e =>
                  setEmail(e.target.value)
                }
              />
            )}

            <p>
              Finance modules require finance
              clearance. Payroll also requires
              payroll clearance. Read and write
              permissions are separate.
            </p>

            {/* PERMISSION CHECKBOXES */}

            <div
              className="
                grid
                gap-2
                sm:grid-cols-3
              "
            >
              {options.map(grant => (
                <label key={grant}>
                  <input
                    type="checkbox"

                    disabled={busy}

                    checked={
                      grants.includes(grant)
                    }

                    onChange={e =>
                      setGrants(
                        e.target.checked

                          ? [
                              ...grants,
                              grant
                            ]

                          : grants.filter(
                              value =>
                                value !== grant
                            )
                      )
                    }
                  />

                  {" "}

                  {grant}
                </label>
              ))}
            </div>

            {/* SAVE EMPLOYEE PERMISSIONS */}

            <button
              className={button}

              disabled={
                busy ||

                !grants.length ||

                (
                  !edit &&
                  !email.trim()
                )
              }

              onClick={() =>
                run(
                  edit

                    ? {
                        action: "grant",

                        subject:
                          edit.subject,

                        version:
                          edit.version,

                        grants
                      }

                    : {
                        action: "invite",

                        email,

                        grants
                      }
                )
              }
            >
              {edit

                ? (
                    edit.active

                      ? "Save permissions"

                      : "Reactivate with selected permissions"
                  )

                : "Send invitation"}
            </button>

            <button
              className={button}

              disabled={busy}

              onClick={clear}
            >
              Clear
            </button>
          </section>

          {/* ==============================
              EXISTING EMPLOYEES
              ============================== */}

          <section className={card}>
            <h2 className="text-xl">
              Employees ({team.staff.length})
            </h2>

            {team.staff.map(member => (
              <div
                key={member.subject}

                className="
                  space-y-2
                  border-t
                  border-slate-700
                  pt-3
                "
              >
                <p>
                  {member.email}

                  {" · "}

                  {member.active
                    ? "Active"
                    : "Suspended"}
                </p>

                <p>
                  {member.grants.join(", ")}
                </p>

                <button
                  className={button}

                  disabled={busy}

                  onClick={() => {
                    setEdit(member);

                    setGrants(member.grants);
                  }}
                >
                  {member.active

                    ? "Edit permissions"

                    : "Set reactivation permissions"}
                </button>

                {/* SUSPEND EMPLOYEE ACCESS */}

                {member.active && (
                  <button
                    className={button}

                    disabled={busy}

                    onClick={() => {
                      if (
                        window.confirm(
                          "Suspend " +

                          member.email +

                          " and clear their permissions?"
                        )
                      ) {
                        void run({
                          action:
                            "suspend",

                          subject:
                            member.subject,

                          version:
                            member.version
                        });
                      }
                    }}
                  >
                    Suspend
                  </button>
                )}
              </div>
            ))}
          </section>

          {/* ==============================
              OUTSTANDING INVITATIONS
              ============================== */}

          <section className={card}>
            <h2 className="text-xl">
              Pending invitations
              {" "}
              ({team.pending.length})
            </h2>

            {team.pending.map(invite => (
              <div key={invite.id}>
                <p>
                  {invite.email}

                  {" · "}

                  Expires{" "}

                  {new Date(
                    invite.expires
                  ).toLocaleString("en-ZA")}
                </p>

                <button
                  className={button}

                  disabled={busy}

                  onClick={() =>
                    run({
                      action:
                        "cancel",

                      id:
                        invite.id,

                      issued:
                        invite.issued
                    })
                  }
                >
                  Cancel invitation
                </button>
              </div>
            ))}
          </section>
        </>
      )}
    </main>
  );
}
