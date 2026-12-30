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
  usePathname
} from "next/navigation";

import {
  clientAuth
} from "@/lib/clientAuth";

/* ==========================================
   STOCKAI-PRO
   CUSTOMER WEBSITE MANAGEMENT
   ========================================== */

type Site = {
  id: string;
  title: string;
};

type Entry = {
  id: string;
  created: number;
  kind: string;
  name: string;
  contact: string;
  message: string;
};

type Props = {
  user: User;
  job: string;
};

type Domain = {
  kind: "existing" | "subdomain";

  state: string;

  host?: string;

  txt?: string;

  routing?: {
    check: string;

    records?: {
      type: string;
      name: string;
      value: string;
    }[];
  };
};

/* ==========================================
   REUSABLE DASHBOARD STYLES
   ========================================== */

const link = `
  text-cyan-200
  underline
  disabled:opacity-60
`;

const button = `
  rounded-xl
  bg-cyan-300
  px-5
  py-3
  font-semibold
  text-slate-950
  disabled:opacity-60
`;

/* ==========================================
   AUTHENTICATED API COMMUNICATION
   ========================================== */

async function api(
  user: User,
  path: string,
  body?: object,
  signal?: AbortSignal
) {
  const token =
    await user.getIdToken();

  /* VERIFY CURRENT CUSTOMER */

  if (
    clientAuth()?.currentUser?.uid !==
    user.uid
  ) {
    throw Error(
      "Sign in again."
    );
  }

  const res = await fetch(
    "/api/" + path,

    {
      method: body
        ? "POST"
        : "GET",

      signal,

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

  const data = await res.json();

  /* PROTECT AGAINST ACCOUNT CHANGES */

  if (
    clientAuth()?.currentUser?.uid !==
    user.uid
  ) {
    throw Error(
      "Sign in again."
    );
  }

  if (!res.ok) {
    throw Error(
      data.error ||
      "Please try again."
    );
  }

  return data;
}

/* ==========================================
   CUSTOMER AUTHENTICATION
   ========================================== */

export default function MyWebsites() {
  const path = usePathname();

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

  return (
    user?.emailVerified &&
    path === "/customer-portal"
  ) ? (
    <Sites
      key={user.uid}
      user={user}
    />
  ) : null;
}

/* ==========================================
   PURCHASED CUSTOMER WEBSITES
   ========================================== */

function Sites({
  user
}: {
  user: User;
}) {
  const [sites, setSites] =
    useState<Site[]>([]);

  const [cursor, setCursor] =
    useState("");

  const [next, setNext] =
    useState("");

  const [retry, setRetry] =
    useState(0);

  const [loading, setLoading] =
    useState(true);

  const [failed, setFailed] =
    useState(false);

  const [busy, setBusy] =
    useState("");

  const [message, setMessage] =
    useState("");

  /* ========================================
     LOAD PURCHASED WEBSITE PROJECTS
     ======================================== */

  useEffect(() => {
    const controller =
      new AbortController();

    const {
      signal
    } = controller;

    setLoading(true);

    setFailed(false);

    api(
      user,

      "portal/purchased-websites?after=" +
        encodeURIComponent(cursor),

      undefined,

      signal
    )
      .then(data => {
        if (signal.aborted) {
          return;
        }

        /* PRESERVE EARLIER PURCHASE PAGES */

        setSites(old => {
          const items = new Map(
            old.map(s => [
              s.id,
              s
            ])
          );

          for (const site of data.sites) {
            items.set(
              site.id,
              site
            );
          }

          return Array.from(
            items.values()
          );
        });

        setNext(
          data.next || ""
        );
      })

      .catch(() => {
        if (!signal.aborted) {
          setFailed(true);
        }
      })

      .finally(() => {
        if (!signal.aborted) {
          setLoading(false);
        }
      });

    return () =>
      controller.abort();

  }, [
    user,
    cursor,
    retry
  ]);

  /* ========================================
     VISIT VERIFIED LIVE WEBSITE
     ======================================== */

  async function visit(site: Site) {
    setBusy(site.id);

    setMessage("");

    try {
      const data = await api(
        user,

        "portal/website-build-status?id=" +
          encodeURIComponent(site.id)
      );

      /* CHECK WEBSITE PUBLICATION STATUS */

      if (data.state !== "live") {
        setMessage(
          site.title +
          " — " +
          (
            data.message ||
            "Please try again later."
          )
        );

        return;
      }

      /* VALIDATE VERIFIED LIVE URL */

      const url = new URL(
        data.url
      );

      if (
        url.protocol !== "https:" ||

        url.href !== url.origin + "/" ||

        url.port ||

        data.progress !== 100 ||

        !Number.isFinite(
          data.validUntil
        ) ||

        data.validUntil <= Date.now()
      ) {
        throw Error();
      }

      /* NAVIGATE ONLY FROM THE OWNER PORTAL */

      if (
        clientAuth()?.currentUser?.uid ===
          user.uid &&

        window.location.pathname ===
          "/customer-portal"
      ) {
        window.location.assign(
          url.href
        );
      }

    } catch {
      setMessage(
        "We couldn’t verify this website. Please try again."
      );

    } finally {
      setBusy("");
    }
  }

  /* HIDE EMPTY PURCHASE SECTION */

  if (
    !sites.length &&
    !next &&
    !failed &&
    !loading
  ) {
    return null;
  }

  /* ========================================
     CUSTOMER WEBSITE DASHBOARD
     ======================================== */

  return (
    <section
      className="
        mx-auto
        max-w-6xl
        px-6
        py-4
        text-white
        print:hidden
      "
    >
      <h2
        className="
          text-xl
          font-semibold
        "
      >
        My websites
      </h2>

      {sites.map(site => (
        <div
          key={site.id}
          className="
            mt-3
            flex
            flex-wrap
            items-center
            justify-between
            gap-4
            rounded-2xl
            border
            border-cyan-300/20
            bg-slate-950/80
            p-5
          "
        >
          {/* CUSTOMER WEBSITE NAME */}

          <span className="break-words">
            {site.title}
            {" · "}
            {site.id.slice(-8)}
          </span>

          {/* LIVE WEBSITE ACCESS */}

          <button
            type="button"
            className={button}
            disabled={!!busy}
            onClick={() =>
              visit(site)
            }
          >
            {busy === site.id
              ? "Checking website…"
              : "Visit my live website"}
          </button>

          {/* DOMAIN MANAGEMENT */}

          <Address
            user={user}
            job={site.id}
          />

          {/* LIVE WEBSITE ENQUIRIES */}

          <Inbox
            user={user}
            job={site.id}
          />
        </div>
      ))}

      {/* CUSTOMER STATUS NOTIFICATIONS */}

      <p
        role="status"
        className="
          mt-3
          text-cyan-100
        "
      >
        {loading
          ? "Loading websites…"
          : failed
            ? "Couldn’t load websites."
            : message}
      </p>

      {/* LOAD ADDITIONAL PURCHASES */}

      {!loading &&
        (failed || next) && (
          <button
            type="button"
            className={link}
            onClick={() =>
              failed
                ? setRetry(n => n + 1)
                : setCursor(next)
            }
          >
            {failed
              ? "Retry"
              : "Load more purchases"}
          </button>
        )}
    </section>
  );
}

/* ==========================================
   CUSTOMER DOMAIN MANAGEMENT
   ========================================== */

function Address({
  user,
  job
}: Props) {
  const [open, toggle] =
    useState(false);

  const [info, show] =
    useState<Domain>();

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  const [build, progress] =
    useState("");

  /* ========================================
     LOAD OR SAVE CUSTOMER DOMAIN
     ======================================== */

  async function load(host?: string) {
    if (busy) {
      return;
    }

    toggle(true);

    lock(true);

    say("");

    progress("");

    try {
      const data = await api(
        user,

        "portal/website-domain",

        host === undefined
          ? {
              id: job,

              action: "status"
            }
          : {
              id: job,

              action: "save",

              host,

              confirm: true
            }
      );

      show(data);

      /* RETRIEVE CURRENT WEBSITE BUILD STATUS */

      const status = await api(
        user,

        "portal/website-build-status?id=" +
          encodeURIComponent(job)
      )
        .catch(() => null);

      progress(
        status?.message ||
        "Build status temporarily unavailable."
      );

    } catch (e) {
      show(undefined);

      say(
        e instanceof Error
          ? e.message
          : "Refresh the address."
      );

    } finally {
      lock(false);
    }
  }

  const route =
    info?.routing;

  /* ========================================
     DOMAIN MANAGEMENT INTERFACE
     ======================================== */

  return (
    <div
      className="
        min-w-0
        basis-full
        space-y-3
        break-words
      "
    >
      <button
        type="button"
        className={link}
        aria-expanded={open}
        disabled={busy}
        onClick={() =>
          open
            ? toggle(false)
            : load()
        }
      >
        {open
          ? "Hide address setup"
          : "Manage website address"}
      </button>

      {open && (
        <>
          {/* WEBSITE BUILD STATUS */}

          <p role="status">
            {busy
              ? "Checking address…"
              : message || build}
          </p>

          {!busy && info && (
            <div
              className="
                space-y-3
                rounded-xl
                border
                border-cyan-900
                bg-slate-900
                p-4
              "
            >
              <h3
                className="
                  break-all
                  font-semibold
                  text-cyan-100
                "
              >
                {info.host ||
                  "Choose your address"}
              </h3>

              {/* AUTOMATIC STOCKAI SUBDOMAIN */}

              {info.kind === "subdomain" ? (
                <p>
                  StockAI-Pro manages this
                  address automatically.
                </p>

              ) : info.state ===
                    "needs_hostname" ||
                  info.state ===
                    "pending_dns" ? (
                <>
                  {/* CUSTOMER DOMAIN FORM */}

                  <form
                    key={
                      info.host || "new"
                    }
                    className="space-y-3"
                    onSubmit={e => {
                      e.preventDefault();

                      const host = String(
                        new FormData(
                          e.currentTarget
                        ).get("host") || ""
                      ).trim();

                      if (
                        info.host &&
                        info.host !== host &&
                        !window.confirm(
                          "Replace this pending address and its TXT verification value?"
                        )
                      ) {
                        return;
                      }

                      void load(host);
                    }}
                  >
                    <label className="block">
                      Full website hostname

                      <input
                        className="
                          mt-2
                          block
                          w-full
                          rounded-lg
                          bg-slate-800
                          p-3
                        "
                        required
                        name="host"
                        maxLength={240}
                        autoCapitalize="none"
                        spellCheck={false}
                        defaultValue={
                          info.host
                        }
                        placeholder="www.yourcompany.co.za"
                      />
                    </label>

                    <label className="block">
                      <input
                        required
                        type="checkbox"
                      />

                      {" "}

                      I control DNS for this
                      address.
                    </label>

                    <button className={button}>
                      Save website address
                    </button>
                  </form>

                  {/* TXT OWNERSHIP VERIFICATION */}

                  {info.txt && (
                    <div
                      className="
                        space-y-2
                        break-all
                      "
                    >
                      <p>
                        Add this TXT record
                        with your DNS provider.
                        Keep existing website
                        records in place.
                      </p>

                      <p>
                        Full record name
                      </p>

                      <code>
                        _stockai.{info.host}
                      </code>

                      <p>
                        Value
                      </p>

                      <code>
                        {info.txt}
                      </code>

                      <p>
                        Ownership checks run
                        automatically. Refresh
                        to see the latest
                        result.
                      </p>
                    </div>
                  )}
                </>

              ) : (
                <p>
                  Address locked.

                  {" "}

                  {info.state === "verified" &&
                    "Ownership verified."}
                </p>
              )}

              {/* ============================
                  DNS DESTINATION DIAGNOSTICS
                  ============================ */}

              {route && (
                <div className="space-y-3">
                  <p>
                    {route.check === "matched"
                      ? "DNS points to approved hosting. HTTPS and publication are checked separately."

                      : route.check ===
                          "configuration"

                        ? "Hosting addresses need administrator configuration. Leave DNS unchanged."

                        : route.check ===
                            "unavailable"

                          ? "DNS lookup unavailable. Refresh before making changes."

                          : route.check ===
                              "missing"

                            ? "No hosting addresses found yet."

                            : "Some DNS addresses differ from the approved hosting addresses."}
                  </p>

                  {/* REQUIRED HOSTING RECORDS */}

                  {[
                    "missing",
                    "different"
                  ].includes(route.check) && (
                    <>
                      <p>
                        Before switching an
                        existing site, confirm
                        hosting is ready and
                        save the old records.
                        Ask your provider to
                        check any conflicting
                        CNAME. Keep mail and
                        TXT records intact.
                      </p>

                      {route.records?.map(r => (
                        <p
                          key={r.value}
                          className="break-all"
                        >
                          <strong>
                            {r.type}
                          </strong>

                          {" · "}

                          {r.name}

                          {" → "}

                          <code>
                            {r.value}
                          </code>
                        </p>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          {/* REFRESH DOMAIN AND BUILD STATUS */}

          <button
            type="button"
            disabled={busy}
            className={link}
            onClick={() => load()}
          >
            Refresh address and build
          </button>
        </>
      )}
    </div>
  );
}

/* ==========================================
   LIVE WEBSITE ENQUIRY INBOX
   ========================================== */

function Inbox({
  user,
  job
}: Props) {
  const [open, setOpen] =
    useState(false);

  const [items, setItems] =
    useState<Entry[]>([]);

  const [next, setNext] =
    useState("");

  const [busy, setBusy] =
    useState(false);

  const [error, setError] =
    useState(false);

  /* ========================================
     LOAD CUSTOMER WEBSITE ENQUIRIES
     ======================================== */

  async function load(after = "") {
    setOpen(true);

    setBusy(true);

    setError(false);

    try {
      const data = await api(
        user,

        "website-enquiries?" +
          new URLSearchParams({
            job,
            after
          })
      );

      setItems(data.items);

      setNext(data.next);

    } catch {
      setError(true);

    } finally {
      setBusy(false);
    }
  }

  /* ========================================
     CUSTOMER ENQUIRY INTERFACE
     ======================================== */

  return (
    <div
      className="
        min-w-0
        basis-full
        space-y-3
        break-words
      "
    >
      <button
        type="button"
        disabled={busy}
        className={link}
        aria-expanded={open}
        onClick={() =>
          open
            ? setOpen(false)
            : load()
        }
      >
        {open
          ? "Hide enquiries"
          : "View live enquiries"}
      </button>

      {open && (
        <>
          <p role="status">
            {busy
              ? "Loading…"
              : error
                ? "Unable to load enquiries."
                : !items.length
                  ? "No live enquiries yet."
                  : ""}
          </p>

          {!busy &&
            !error &&
            items.map(item => (
              <article
                key={item.id}
                className="
                  rounded-xl
                  border
                  border-white/15
                  p-4
                "
              >
                <h3 className="font-semibold">
                  {item.kind}

                  {" · "}

                  {item.name}
                </h3>

                <p
                  className="
                    text-sm
                    text-cyan-100
                  "
                >
                  {new Date(
                    item.created
                  ).toLocaleString()}

                  {" · "}

                  {item.id.slice(0, 12)}
                </p>

                <p>
                  {item.contact}
                </p>

                <p
                  className="
                    mt-2
                    whitespace-pre-wrap
                  "
                >
                  {item.message}
                </p>
              </article>
            ))}

          {/* REFRESH NEWEST ENQUIRIES */}

          <button
            type="button"
            disabled={busy}
            onClick={() => load()}
            className={link + " mr-5"}
          >
            Refresh newest
          </button>

          {/* LOAD OLDER ENQUIRIES */}

          {next && (
            <button
              type="button"
              disabled={busy}
              className={link}
              onClick={() => load(next)}
            >
              Older enquiries
            </button>
          )}
        </>
      )}
    </div>
  );
}
