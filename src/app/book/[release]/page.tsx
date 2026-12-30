"use client";

import {
  useParams
} from "next/navigation";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent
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
   APPOINTMENT BOOKING INTERFACE
   ========================================== */

type Slot = {
  id: string;

  resource: string;

  startsAt: number;

  endsAt: number;

  state?: string;

  name?: string;

  contact?: string;
};

type Site = {
  id: string;

  title: string;

  test: boolean;
};

const field =
  "block w-full bg-slate-900 border border-white/20 p-3 rounded-xl";

const button =
  "rounded-xl bg-cyan-300 text-slate-950 font-semibold px-4 py-2 disabled:opacity-50";

/* ==========================================
   BOOKING PAGE
   ========================================== */

export default function Page() {
  const {
    release
  } = useParams<{
    release: string;
  }>();

  return (
    <main
      className="
        mx-auto
        my-10
        max-w-2xl
        rounded-3xl
        bg-slate-950/95
        p-6
        text-white
        space-y-5
      "
    >
      {release === "manage"
        ? <Manager />

        : (
          <Schedule
            key={release}
            release={release}
          />
        )}
    </main>
  );
}

/* ==========================================
   BUSINESS OWNER BOOKING MANAGEMENT
   ========================================== */

function Manager() {
  const [user, setUser] =
    useState<User | null>(null);

  const [sites, setSites] =
    useState<Site[]>([]);

  const [site, select] = useState("");

  const [message, say] = useState(
    "Sign in to your customer portal to manage bookings."
  );

  useEffect(() => {
    const auth = clientAuth();

    if (!auth) return;

    let current = 0;

    const off = onAuthStateChanged(
      auth,

      async user => {
        const version = ++current;

        setUser(null);

        select("");

        setSites([]);

        if (!user) {
          return say(
            "Sign in to your customer portal to manage bookings."
          );
        }

        say("Loading websites…");

        try {
          const res = await fetch(
            "/api/portal",

            {
              headers: {
                Authorization:
                  "Bearer " +
                  await user.getIdToken()
              },

              cache: "no-store"
            }
          );

          if (!res.ok) {
            throw Error();
          }

          const data = await res.json();

          if (version !== current) {
            return;
          }

          setSites(
            data.projects.filter(
              (project: Site) =>
                !project.test
            )
          );

          setUser(user);

          say("");

        } catch {
          if (version === current) {
            say("Could not load websites.");
          }
        }
      }
    );

    return () => {
      current++;

      off();
    };
  }, []);

  return (
    <>
      <h1 className="text-2xl font-semibold">
        Manage bookings
      </h1>

      <a
        href="/customer-portal"
        className="text-cyan-200 underline"
      >
        Customer portal
      </a>

      <p role="status">
        {message}
      </p>

      {user && (
        <select
          aria-label="Website"
          className={field}
          value={site}
          onChange={e => select(e.target.value)}
        >
          <option value="">
            Choose a website with bookings enabled
          </option>

          {sites.map(item => (
            <option
              key={item.id}
              value={item.id}
            >
              {item.title} · {item.id.slice(-8)}
            </option>
          ))}
        </select>
      )}

      {user && site && (
        <Schedule
          key={user.uid + site}
          release={site}
          user={user}
        />
      )}
    </>
  );
}

/* ==========================================
   APPOINTMENT SCHEDULE
   ========================================== */

function Schedule({
  release,
  user
}: {
  release: string;
  user?: User;
}) {
  const [items, setItems] =
    useState<Slot[]>([]);

  const [next, setNext] = useState("");

  const [busy, lock] = useState(false);

  const [message, say] = useState("");

  const [done, finish] = useState("");

  const ticket = useRef("");

  const seq = useRef(0);

  /* ========================================
     COMMUNICATE WITH BOOKING SERVICE
     ======================================== */

  async function run(
    action: string,
    values: object = {}
  ) {
    const n = ++seq.current;

    lock(true);

    say("");

    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json"
      };

      if (user) {
        headers.Authorization =
          "Bearer " +
          await user.getIdToken();
      }

      const res = await fetch(
        "/api/website-bookings",

        {
          method: "POST",

          headers,

          cache: "no-store",

          body: JSON.stringify({
            action,

            ...values,

            ...(
              user
                ? { project: release }
                : { release }
            )
          })
        }
      );

      const data = await res.json();

      if (
        n !== seq.current ||

        (
          user &&
          clientAuth()?.currentUser?.uid !==
            user.uid
        )
      ) {
        return;
      }

      if (!res.ok) {
        throw Error(
          data.error ||
          "Unable to confirm."
        );
      }

      /* VISITOR BOOKING CONFIRMED */

      if (action === "reserve") {
        finish(data.reference);

        return;
      }

      /* REFRESH OWNER AVAILABILITY */

      if (
        action === "publish" ||
        action === "withdraw"
      ) {
        ticket.current = "";

        await run("list");

        return;
      }

      setItems(data.items);

      setNext(data.next);

      if (!data.items.length) {
        say("No upcoming times.");
      }

    } catch (error) {
      if (n === seq.current) {
        say(
          error instanceof Error
            ? error.message
            : "Please retry."
        );
      }

    } finally {
      if (n === seq.current) {
        lock(false);
      }
    }
  }

  /* LOAD CURRENT APPOINTMENTS */

  useEffect(() => {
    void run(
      user
        ? "list"
        : "available"
    );

    return () => {
      seq.current++;
    };
  }, [release, user]);

  /* ========================================
     SUBMIT APPOINTMENT
     ======================================== */

  function submit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    if (busy) {
      return;
    }

    const form = new FormData(
      event.currentTarget
    );

    ticket.current ||= crypto.randomUUID();

    if (user) {
      void run("publish", {
        ticket: ticket.current,

        resource: form.get("resource"),

        startsAt: Date.parse(
          String(form.get("start"))
        ),

        endsAt: Date.parse(
          String(form.get("end"))
        )
      });

    } else {
      void run("reserve", {
        ticket: ticket.current,

        slot: form.get("slot"),

        name: form.get("name"),

        contact: form.get("contact"),

        consent: form.has("consent")
      });
    }
  }

  /* BOOKING CONFIRMATION */

  if (done) {
    return (
      <p role="status">
        Booking confirmed.
        {" "}
        Reference · {done}
      </p>
    );
  }

  /* ========================================
     SCHEDULE INTERFACE
     ======================================== */

  return (
    <>
      {!user && (
        <h1 className="text-2xl font-semibold">
          Book an appointment
        </h1>
      )}

      <p>
        Times use your device’s time zone
        {" · "}
        {
          Intl.DateTimeFormat()
            .resolvedOptions()
            .timeZone
        }
      </p>

      <form onSubmit={submit}>
        <fieldset
          disabled={busy}
          className="space-y-4"
        >
          {/* BUSINESS OWNER CONTROLS */}

          {user && (
            <>
              <label className="block">
                Public service or resource

                <input
                  className={field}
                  required
                  name="resource"
                  maxLength={100}
                />
              </label>

              <label className="block">
                Start

                <input
                  className={field}
                  type="datetime-local"
                  name="start"
                  required
                />
              </label>

              <label className="block">
                End

                <input
                  className={field}
                  type="datetime-local"
                  name="end"
                  required
                />
              </label>

              <button className={button}>
                Publish available time
              </button>
            </>
          )}

          {/* APPOINTMENT TIMES */}

          {items.map(slot => (
            <div
              key={slot.id}
              className="
                border
                border-white/20
                rounded-xl
                p-3
                break-words
              "
            >
              <label>
                {!user && (
                  <input
                    type="radio"
                    name="slot"
                    value={slot.id}
                    required
                  />
                )}

                {" "}

                {slot.resource}

                {" · "}

                {
                  new Date(
                    slot.startsAt
                  ).toLocaleString()
                }

                {" – "}

                {
                  new Date(
                    slot.endsAt
                  ).toLocaleString()
                }
              </label>

              {user && (
                slot.state === "open"

                  ? (
                    <button
                      type="button"
                      className="ml-3 underline"
                      onClick={() =>
                        run("withdraw", {
                          slot: slot.id
                        })
                      }
                    >
                      Withdraw
                    </button>
                  )

                  : (
                    <p>
                      {slot.name}
                      {" · "}
                      {slot.contact}
                      {" · "}
                      {slot.id.slice(0, 12)}
                    </p>
                  )
              )}
            </div>
          ))}

          {/* PUBLIC VISITOR DETAILS */}

          {!user && items.length > 0 && (
            <>
              <label className="block">
                Your name

                <input
                  className={field}
                  required
                  name="name"
                  maxLength={100}
                />
              </label>

              <label className="block">
                Email or phone

                <input
                  className={field}
                  required
                  name="contact"
                  maxLength={160}
                />
              </label>

              <label className="block">
                <input
                  type="checkbox"
                  required
                  name="consent"
                />

                {" "}

                Share my details with the
                business for this appointment.
              </label>

              <button className={button}>
                Confirm booking
              </button>
            </>
          )}
        </fieldset>
      </form>

      <p role="status">
        {busy
          ? "Checking…"
          : message}
      </p>

      <button
        disabled={busy}
        className="underline"
        onClick={() =>
          run(
            user
              ? "list"
              : "available"
          )
        }
      >
        Refresh
      </button>

      {next && (
        <button
          disabled={busy}
          className="ml-4 underline"
          onClick={() =>
            run(
              user
                ? "list"
                : "available",

              {
                after: next
              }
            )
          }
        >
          Later times
        </button>
      )}
    </>
  );
}
