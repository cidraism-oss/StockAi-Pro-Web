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

type Row = {
  id: string;
  actor: string;
  feed: string;
  last: number;
  status: string;
  peak: number;
  level: string;
};

type Detail = Row & {
  version: string;

  actions: string[];

  until: number;

  related?: string;

  events: {
    id: string;
    action: string;
    by: string;
    at: number;
    note: string;
    expires: number;
  }[];
};

const home =
  "/admin-portal/security";

const link =
  "text-cyan-200 underline";

const time = (
  value: number
) =>
  new Date(value).toLocaleString(
    "en-ZA",

    {
      timeZone:
        "Africa/Johannesburg"
    }
  );

function Centre({
  user
}: {
  user: User;
}) {
  const [rows, list] =
    useState<Row[]>([]);

  const [next, more] =
    useState("");

  const [item, show] =
    useState<Detail>();

  const [note, write] =
    useState("");

  const [minutes, duration] =
    useState(15);

  const [message, say] =
    useState("Loading incidents…");

  const [busy, lock] =
    useState(false);

  async function request(
    body?: object
  ) {
    const token =
      await user.getIdToken();

    const res = await fetch(
      "/api/admin/shield/incidents" +
        location.search,

      {
        method: body
          ? "POST"
          : "GET",

        cache: "no-store",

        headers: {
          Authorization:
            "Bearer " + token,

          "Content-Type":
            "application/json"
        },

        body: body
          ? JSON.stringify(body)
          : undefined
      }
    );

    if (!res.ok) {
      throw Error();
    }

    return res.json();
  }

  useEffect(() => {
    let active = true;

    request()
      .then(data => {
        if (!active) {
          return;
        }

        if (data.id) {
          show(data);
        } else {
          list(data.rows);

          more(data.next);
        }

        say(
          data.rows?.length === 0
            ? "No recorded incidents on this page."
            : ""
        );
      })
      .catch(() => {
        if (active) {
          say(
            "Cannot load incidents. Check owner access and refresh."
          );
        }
      });

    return () => {
      active = false;
    };
  }, []);

  async function decide(
    action: string
  ) {
    if (
      !item ||
      busy ||
      !note.trim()
    ) {
      return;
    }

    if (
      action === "restrict" &&

      !confirm(
        "Restrict customer API access for " +
          item.actor +
          " for " +
          minutes +
          " minutes?"
      )
    ) {
      return;
    }

    lock(true);

    try {
      await request({
        id: item.id,

        version: item.version,

        action,

        note,

        minutes
      });

      location.reload();
    } catch {
      say(
        "Decision unconfirmed. Refresh and check the history before retrying."
      );
    }
  }

  return (
    <main
      className="
        glass-panel
        mx-auto
        max-w-5xl
        space-y-4
        break-words
        p-6
      "
    >
      <h1
        className="
          gradient-text
          text-3xl
          font-bold
        "
      >
        Security incidents
      </h1>

      <a
        href={home}
        className={link}
      >
        Latest incidents
      </a>

      <p role="status">
        {message}
      </p>

      {rows.map(
        row => (
          <p key={row.id}>
            <a
              className={link}

              href={
                home +
                "?id=" +
                row.id
              }
            >
              {row.level}

              {" · "}

              {row.feed}

              {" · "}

              {row.actor}
            </a>

            {" · "}

            {row.status}

            {" · "}

            {time(row.last)}
          </p>
        )
      )}

      {next && (
        <a
          className={link}

          href={
            home +
            "?after=" +
            next
          }
        >
          Next page
        </a>
      )}

      {item && (
        <>
          <h2 className="text-xl">
            {item.level}

            {" · "}

            {item.feed}

            {" · "}

            {item.status}
          </h2>

          <p>
            Account or worker

            {" · "}

            {item.actor}
          </p>

          <p>
            Peak count

            {" · "}

            {item.peak}

            {" · Last activity · "}

            {time(item.last)}

            {" SAST"}
          </p>

          {item.until > 0 && (
            <p className="text-amber-200">
              Restricted until{" "}

              {time(item.until)}

              {" SAST "}

              {item.related && (
                <a
                  className={link}

                  href={
                    home +
                    "?id=" +
                    item.related
                  }
                >
                  View responsible incident
                </a>
              )}
            </p>
          )}

          <textarea
            aria-label="Investigation note"

            className="
              w-full
              rounded-xl
              bg-slate-950
              p-3
            "

            placeholder="Enter a reason or investigation note. Omit passwords and private records."

            value={note}

            maxLength={500}

            onChange={e =>
              write(e.target.value)
            }
          />

          {item.actions.includes(
            "restrict"
          ) && (
            <label>
              Customer API restriction duration

              {" "}

              <select
                className="bg-slate-950 p-2"

                value={minutes}

                onChange={e =>
                  duration(
                    Number(e.target.value)
                  )
                }
              >
                <option value={15}>
                  15 minutes
                </option>

                <option value={60}>
                  1 hour
                </option>

                <option value={1440}>
                  24 hours
                </option>
              </select>
            </label>
          )}

          <div
            className="
              flex
              flex-wrap
              gap-3
            "
          >
            {item.actions.map(
              action => (
                <button
                  key={action}

                  disabled={
                    busy ||
                    !note.trim()
                  }

                  className="
                    rounded-xl
                    border
                    border-cyan-300/50
                    px-4
                    py-2
                    capitalize
                    disabled:opacity-50
                  "

                  onClick={() =>
                    decide(action)
                  }
                >
                  {action === "note"

                    ? "Save note"

                    : action.replace(
                        "-",
                        " "
                      )}
                </button>
              )
            )}
          </div>

          <h2>
            Latest 30 decisions
          </h2>

          {item.events.map(
            event => (
              <p key={event.id}>
                {time(event.at)}

                {" · "}

                {event.by}

                {" · "}

                {event.action}

                {event.expires > 0 &&
                  " until " +
                  time(event.expires)}

                {" · "}

                {event.note}
              </p>
            )
          )}
        </>
      )}
    </main>
  );
}

export default function Security() {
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
        <Centre
          user={user}

          key={user.uid}
        />
      )

    : (
        <p>
          Sign in with the owner account.
        </p>
      );
}
