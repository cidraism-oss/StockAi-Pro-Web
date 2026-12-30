"use client";

import {
  useEffect,
  useState
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import { usePathname } from "next/navigation";
import { clientAuth } from "@/lib/clientAuth";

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

export default function MyWebsites() {
  const path = usePathname();

  const [user, setUser] =
    useState<User | null>(null);

  useEffect(() => {
    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,
        setUser
      );
    }
  }, []);

  if (
    !user ||
    !user.emailVerified ||
    path !== "/customer-portal"
  ) {
    return null;
  }

  return (
    <Sites
      key={user.uid}
      user={user}
    />
  );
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

  const [cursor, setCursor] = useState("");
  const [next, setNext] = useState("");
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");

  /* ========================================
     LOAD PURCHASED WEBSITES
     ======================================== */

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    setLoading(true);
    setFailed(false);

    async function load() {
      const token = await user.getIdToken();

      const res = await fetch(
        "/api/portal/purchased-websites?after=" +
          encodeURIComponent(cursor),
        {
          headers: {
            Authorization: "Bearer " + token
          },
          cache: "no-store",
          signal
        }
      );

      if (!res.ok) {
        throw Error();
      }

      const data = await res.json();

      if (signal.aborted) return;

      setSites(old => {
        const items = new Map(
          old.map(s => [s.id, s])
        );

        for (const site of data.sites) {
          items.set(site.id, site);
        }

        return Array.from(items.values());
      });

      setNext(data.next || "");
    }

    load()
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

    return () => controller.abort();
  }, [user, cursor, retry]);

  /* ========================================
     VERIFY AND VISIT LIVE WEBSITE
     ======================================== */

  async function visit(site: Site) {
    setBusy(site.id);
    setMessage("");

    try {
      const token = await user.getIdToken();

      const res = await fetch(
        "/api/portal/website-build-status?id=" +
          encodeURIComponent(site.id),
        {
          headers: {
            Authorization: "Bearer " + token
          },
          cache: "no-store"
        }
      );

      if (!res.ok) {
        throw Error();
      }

      const data = await res.json();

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

      const url = new URL(data.url);

      if (
        url.protocol !== "https:" ||
        url.href !== url.origin + "/" ||
        url.port ||
        data.progress !== 100 ||
        !Number.isFinite(data.validUntil) ||
        data.validUntil <= Date.now()
      ) {
        throw Error();
      }

      if (
        clientAuth()?.currentUser?.uid === user.uid &&
        window.location.pathname === "/customer-portal"
      ) {
        window.location.assign(url.href);
      }
    } catch {
      setMessage(
        "We couldn’t verify this website. Please try again."
      );
    } finally {
      setBusy("");
    }
  }

  if (
    !sites.length &&
    !next &&
    !failed &&
    !loading
  ) {
    return null;
  }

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
      <h2 className="text-xl font-semibold">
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
          <span className="break-words">
            {site.title} · {site.id.slice(-8)}
          </span>

          <button
            type="button"
            disabled={!!busy}
            onClick={() => visit(site)}
            className="
              rounded-xl
              bg-cyan-300
              px-5
              py-3
              font-semibold
              text-slate-950
              disabled:opacity-60
            "
          >
            {busy === site.id
              ? "Checking website…"
              : "Visit my live website"}
          </button>

          <Inbox
            user={user}
            job={site.id}
          />
        </div>
      ))}

      <p
        role="status"
        className="mt-3 text-cyan-100"
      >
        {loading
          ? "Loading websites…"
          : failed
            ? "Couldn’t load websites."
            : message}
      </p>

      {!loading && (failed || next) && (
        <button
          type="button"
          className="text-cyan-200 underline"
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
   LIVE WEBSITE ENQUIRY INBOX
   ========================================== */

function Inbox({
  user,
  job
}: {
  user: User;
  job: string;
}) {
  const [open, setOpen] = useState(false);

  const [items, setItems] =
    useState<Entry[]>([]);

  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function load(after = "") {
    setOpen(true);
    setBusy(true);
    setError(false);

    try {
      const token = await user.getIdToken();

      const query = new URLSearchParams({
        job,
        after
      });

      const res = await fetch(
        "/api/website-enquiries?" + query,
        {
          headers: {
            Authorization: "Bearer " + token
          },
          cache: "no-store"
        }
      );

      if (!res.ok) {
        throw Error();
      }

      const data = await res.json();

      if (
        clientAuth()?.currentUser?.uid !== user.uid
      ) {
        return;
      }

      setItems(data.items);
      setNext(data.next);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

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
        aria-expanded={open}
        className="text-cyan-200 underline"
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
                  {item.kind} · {item.name}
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
                  {" "}·{" "}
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

          <button
            type="button"
            disabled={busy}
            onClick={() => load()}
            className="
              mr-5
              text-cyan-200
              underline
            "
          >
            Refresh newest
          </button>

          {next && (
            <button
              type="button"
              disabled={busy}
              onClick={() => load(next)}
              className="
                text-cyan-200
                underline
              "
            >
              Older enquiries
            </button>
          )}
        </>
      )}
    </div>
  );
}
