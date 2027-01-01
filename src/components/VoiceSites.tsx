"use client";

import {
  useEffect,
  useRef,
  useState
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "../lib/clientAuth";

import type {
  Capability
} from "../lib/aiCapabilities";

type Site = {
  id: string;
  title: string;
};

type Ticket = {
  site: Site;
  confirmation: string;
  expires: number;
};

type Props = {
  id: Capability;
  back: () => void;
};

const btn =
  "rounded-lg border border-cyan-700 px-3 py-2 text-cyan-100 disabled:opacity-50";

export default function VoiceSites({
  id,
  back
}: Props) {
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

  return (
    <>
      <button
        className={btn}
        type="button"
        onClick={back}
      >
        Back to commands
      </button>

      {user ? (
        <Picker
          key={user.uid + ":" + id}
          user={user}
          id={id}
        />
      ) : (
        <p>
          Sign in as the website owner.
        </p>
      )}
    </>
  );
}

function Picker({
  user,
  id
}: {
  user: User;
  id: Capability;
}) {
  const [sites, setSites] =
    useState<Site[]>([]);

  const [next, setNext] =
    useState("");

  const [busy, setBusy] =
    useState(false);

  const [message, say] =
    useState("");

  const [ticket, setTicket] =
    useState<Ticket | null>(null);

  const lock = useRef(false);
  const alive = useRef(false);

  const label = id.replace(".", " ");

  useEffect(() => {
    alive.current = true;

    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (!ticket) return;

    const timer = setTimeout(
      () => {
        setTicket(null);

        say(
          "Confirmation expired. Select the website again."
        );
      },
      Math.max(
        0,
        ticket.expires - Date.now()
      )
    );

    return () => clearTimeout(timer);
  }, [ticket]);

  async function run(
    site?: Site,
    approval?: Ticket
  ) {
    if (lock.current) return;

    lock.current = true;

    setBusy(true);
    setTicket(null);

    say("Checking…");

    try {
      const owner = user.uid;

      const token =
        await user.getIdToken();

      let body: string | undefined;

      let project = "";

      if (site) {
        const bytes =
          new TextEncoder().encode(
            JSON.stringify([
              owner,
              site.id,
              "live"
            ])
          );

        const digest =
          await crypto.subtle.digest(
            "SHA-256",
            bytes
          );

        project =
          "project-" +
          Array.from(
            new Uint8Array(digest),
            b =>
              b.toString(16).padStart(2, "0")
          ).join("");

        if (
          approval &&
          (
            approval !== ticket ||
            approval.site !== site ||
            Date.now() >= approval.expires
          )
        ) {
          throw Error();
        }

        body = JSON.stringify({
          id,
          owner,
          project,

          ...(approval
            ? {
                confirmation:
                  approval.confirmation,

                confirm: true
              }
            : {})
        });
      }

      const valid = () =>
        alive.current &&
        clientAuth()?.currentUser?.uid === owner;

      if (!valid()) return;

      const url = site
        ? "capabilities"
        : "purchased-websites?after=" +
          encodeURIComponent(next);

      const res = await fetch(
        "/api/portal/" + url,
        {
          method: site ? "POST" : "GET",

          cache: "no-store",

          body,

          headers: {
            Authorization: "Bearer " + token,
            "Content-Type": "application/json"
          }
        }
      );

      if (!res.ok) throw Error();

      const data = await res.json();

      if (!valid()) return;

      if (!site) {
        const rows: Site[] = data.sites;

        if (
          !Array.isArray(rows) ||
          rows.some(
            s =>
              !/^brief-[a-f0-9]{64}$/.test(
                s.id
              ) ||
              typeof s.title !== "string"
          )
        ) {
          throw Error();
        }

        setSites(old => [
          ...old,
          ...rows
        ]);

        setNext(data.next || "");

        say(
          rows.length
            ? "Select a website."
            : data.next
              ? "Load more to continue."
              : "No more paid websites."
        );

        return;
      }

      if (
        data.id !== id ||
        typeof data.enabled !== "boolean"
      ) {
        throw Error();
      }

      if (
        data.status ===
        "confirmation_required"
      ) {
        if (
          approval ||
          ![
            "cart.enable",
            "cart.disable"
          ].includes(id) ||
          data.project !== project ||
          data.desired !==
            (id === "cart.enable") ||
          !Number.isSafeInteger(data.expires) ||
          !/^[a-f0-9]{64}$/.test(
            data.confirmation
          )
        ) {
          throw Error();
        }

        setTicket({
          site,
          confirmation: data.confirmation,
          expires: data.expires
        });

        say("Confirm within two minutes.");

        return;
      }

      if (
        ![
          "read",
          "applied",
          "unchanged"
        ].includes(data.status)
      ) {
        throw Error();
      }

      say(
        site.title +
          " · " +
          site.id.slice(-8) +
          " · " +
          id.split(".")[0] +
          (
            data.enabled
              ? " enabled"
              : " disabled"
          )
      );
    } catch {
      say(
        approval
          ? "Result unknown. Check cart status before retrying."
          : "Check access, live website settings and connection."
      );
    } finally {
      lock.current = false;

      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <strong className="block capitalize">
        {label}
      </strong>

      {ticket ? (
        <>
          <p>
            {id === "cart.enable"
              ? "Enable"
              : "Disable"}{" "}
            cart on {ticket.site.title} ·{" "}
            {ticket.site.id.slice(-8)}?
          </p>

          <button
            type="button"
            className={btn}
            onClick={() =>
              run(ticket.site, ticket)
            }
          >
            Confirm change
          </button>

          <button
            type="button"
            className={btn}
            onClick={() => {
              setTicket(null);
              say("Cancelled.");
            }}
          >
            Cancel
          </button>
        </>
      ) : (
        <>
          {sites.map(s => (
            <button
              key={s.id}
              className={btn + " block"}
              type="button"
              disabled={busy}
              onClick={() => run(s)}
            >
              {s.title} · {s.id.slice(-8)}
            </button>
          ))}

          {(next || !sites.length) && (
            <button
              type="button"
              className={btn}
              disabled={busy}
              onClick={() => run()}
            >
              {next
                ? "Load more"
                : "Show my websites"}
            </button>
          )}
        </>
      )}

      <p role="status">
        {message}
      </p>
    </div>
  );
}
