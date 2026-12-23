"use client";

import WebsiteUpgrades from "@/components/WebsiteUpgrades";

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
   STOCKAI-PRO WEBSITE FEATURE MANAGEMENT
   ========================================== */

type Project = {
  id: string;

  title: string;

  test: boolean;
};

type Item = {
  key: string;

  label: string;

  approved: boolean;

  enabled: boolean;
};

type Settings = {
  version: number;

  active: boolean;

  items: Item[];
};

/* ==========================================
   AUTHENTICATED FEATURE REQUEST
   ========================================== */

async function request(
  user: User,

  body?: object
) {
  const token =
    await user.getIdToken();

  if (
    clientAuth()?.currentUser?.uid !==
      user.uid
  ) {
    throw Error(
      "Sign in again."
    );
  }

  const res = await fetch(
    body
      ? "/api/portal/website-features"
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

  const data =
    await res.json();

  if (!res.ok) {
    throw Error(
      data.message ||
      "Could not load your projects."
    );
  }

  return data;
}

/* ==========================================
   WEBSITE FEATURES DASHBOARD
   ========================================== */

export default function WebsiteFeatures() {
  const [user, setUser] =
    useState<User | null>(null);

  const [open, setOpen] =
    useState(false);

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

  if (!user) {
    return null;
  }

  return (
    <details
      className="
        mx-auto
        max-w-6xl
        px-6
        py-3
        print:hidden
      "

      onToggle={event =>
        setOpen(
          event.currentTarget.open
        )
      }
    >
      <summary
        className="
          cursor-pointer
          font-semibold
          text-cyan-200
        "
      >
        Website features
      </summary>

      {open && (
        <Panel
          key={user.uid}
          user={user}
        />
      )}
    </details>
  );
}

/* ==========================================
   CUSTOMER FEATURE CONTROL PANEL
   ========================================== */

function Panel({
  user
}: {
  user: User;
}) {
  const [projects, list] =
    useState<Project[]>([]);

  const [project, choose] =
    useState("");

  const [data, show] =
    useState<Settings>();

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  /* RETRIEVE CUSTOMER PROJECTS */

  useEffect(() => {
    let current = true;

    request(user)
      .then(result => {
        if (current) {
          list(
            result.projects.filter(
              (p: Project) => !p.test
            )
          );
        }
      })
      .catch(error => {
        if (current) {
          say(error.message);
        }
      });

    return () => {
      current = false;
    };

  }, [user]);

  /* ========================================
     LOAD OR UPDATE WEBSITE FEATURES
     ======================================== */

  async function load(
    id: string,

    item?: Item
  ) {
    if (busy) {
      return;
    }

    /* REQUEST OWNER CONFIRMATION */

    if (
      item &&

      !window.confirm(
        (
          item.enabled
            ? "Disable "
            : "Enable "
        ) +

        item.label +

        " for this project? Existing records will be retained." +

        (
          item.key === "shop" &&
          item.enabled

            ? " The cart preference will also switch off."

            : ""
        )
      )
    ) {
      return;
    }

    choose(id);

    say("");

    if (!item) {
      show(undefined);
    }

    if (!id) {
      return;
    }

    lock(true);

    try {
      const result = await request(
        user,

        item

          ? {
              project: id,

              action: "set",

              feature: item.key,

              enabled:
                !item.enabled,

              version:
                data?.version
            }

          : {
              project: id,

              action: "status"
            }
      );

      show(result);

      if (item) {
        say(
          item.label +
          " settings saved."
        );
      }

    } catch (error) {
      show(undefined);

      say(
        error instanceof Error

          ? error.message

          : "Refresh to check your settings."
      );

    } finally {
      lock(false);
    }
  }

  /* ========================================
     DISPLAY WEBSITE FEATURE SWITCHES
     ======================================== */

  return (
    <div
      className="
        mt-4
        space-y-4
        rounded-xl
        border
        border-slate-700
        bg-slate-950/90
        p-5
      "
    >
      <p>
        Choose a registered website.
        Changing access keeps existing records
        and does not change billing.
      </p>

      {/* WEBSITE PROJECT SELECTOR */}

      <select
        className="
          w-full
          rounded-lg
          bg-slate-800
          p-3
        "

        aria-label="Website project"

        disabled={busy}

        value={project}

        onChange={event =>
          void load(
            event.target.value
          )
        }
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

      {/* MANUAL SETTINGS REFRESH */}

      {project && (
        <button
          disabled={busy}

          className="
            text-cyan-200
            underline
          "

          onClick={() =>
            void load(project)
          }
        >
          Refresh settings
        </button>
      )}

      <p role="status">
        {busy
          ? "Working…"
          : message}
      </p>

      {/* FEATURE MANAGEMENT */}

      {data && (
        <>
          {!data.active && (
            <p className="text-amber-300">
              Settings apply when the website
              is activated.
            </p>
          )}

          {data.items.map(item => (
            <div
              key={item.key}

              className="
                flex
                items-center
                justify-between
                gap-4
                border-t
                border-slate-700
                py-3
              "
            >
              <span>
                {item.label}
              </span>

              {item.approved ? (
                <button
                  role="switch"

                  aria-checked={
                    item.enabled
                  }

                  aria-label={
                    item.label
                  }

                  disabled={
                    busy ||

                    (
                      item.key === "cart" &&

                      !data.items.some(
                        entry =>
                          entry.key === "shop" &&

                          entry.enabled
                      )
                    )
                  }

                  onClick={() =>
                    void load(
                      project,

                      item
                    )
                  }

                  className={
                    "rounded-full px-5 py-2 " +

                    (
                      item.enabled

                        ? "bg-cyan-300 text-slate-950"

                        : "bg-slate-700 text-white"
                    )
                  }
                >
                  {item.enabled
                    ? "On"
                    : "Off"}
                </button>

              ) : (
                <span
                  className="text-slate-400"
                >
                  Not included
                </span>
              )}
            </div>
          ))}

<WebsiteUpgrades project={project} />
          
          <p
            className="
              text-sm
              text-slate-300
            "
          >
            The cart preference records your
            choice only. It requires the catalogue.
            Ordering and online payments are not
            active through this switch.
          </p>
        </>
      )}
    </div>
  );
}
