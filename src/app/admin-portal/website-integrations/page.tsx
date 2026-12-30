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
   WEBSITE INTEGRATION REVIEW TYPES
   ========================================== */

type Item = {
  job: string;

  project: string;

  digest: string;

  version: number;

  status: string;

  senderCheck: {
    domain: string;

    checkedAt: number;

    passed: boolean;
  } | null;

  services: {
    id: string;

    title: string;

    setup: string;

    state: string;
  }[];
};

/* ==========================================
   SUPER ADMIN AUTHENTICATION
   ========================================== */

export default function IntegrationPage() {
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

  return user ? (
    <Queue
      key={user.uid}
      user={user}
    />
  ) : (
    <p className="p-6 text-white">
      Sign in with the owner account
      to review integrations.
    </p>
  );
}

/* ==========================================
   WEBSITE INTEGRATION MANAGEMENT QUEUE
   ========================================== */

function Queue({
  user
}: {
  user: User;
}) {
  const [items, setItems] =
    useState<Item[]>([]);

  const [after, setAfter] =
    useState("");

  const [next, setNext] =
    useState("");

  const [busy, setBusy] =
    useState(false);

  const [notice, setNotice] =
    useState(
      "Select Load reviews to begin."
    );

  const button = `
    rounded-xl
    bg-cyan-300
    px-4
    py-2
    font-semibold
    text-slate-950
    disabled:opacity-50
  `;

  /* ========================================
     CONTROLLED EMAIL DELIVERY TEST
     ======================================== */

  async function testEmail(
    item: Item,

    action: "send" | "status"
  ) {
    if (
      busy ||

      (
        action === "send" &&

        !window.confirm(
          "Send one test to delivered@resend.dev using the configured Resend account?"
        )
      )
    ) {
      return;
    }

    setBusy(true);

    setNotice(
      "Checking email test…"
    );

    try {
      const token =
        await user.getIdToken();

      if (
        clientAuth()?.currentUser?.uid !==
        user.uid
      ) {
        return;
      }

      const res = await fetch(
        "/api/admin/website-integrations/email",

        {
          method: "POST",

          cache: "no-store",

          headers: {
            Authorization:
              "Bearer " + token,

            "Content-Type":
              "application/json"
          },

          body: JSON.stringify({
            job: item.job,

            digest: item.digest,

            version: item.version,

            action,

            confirm:
              action === "send"
          })
        }
      );

      const data =
        await res.json();

      if (res.status === 403) {
        setItems([]);

        setNext("");

        setAfter("");
      }

      setNotice(
        res.ok

          ? item.job.slice(-8) +

            " · Simulated delivery " +

            data.state +

            ". Live access is unchanged."

          : data.error ||
            "Refresh the review."
      );
    } catch {
      setNotice(
        "Test unconfirmed. Check its status before retrying."
      );
    } finally {
      setBusy(false);
    }
  }

  /* ========================================
     LOAD OR UPDATE REVIEW RECORDS
     ======================================== */

  async function request(
    cursor: string,

    update?: object
  ) {
    if (busy) {
      return;
    }

    setBusy(true);

    setNotice("Please wait…");

    try {
      const token =
        await user.getIdToken();

      if (
        clientAuth()?.currentUser?.uid !==
        user.uid
      ) {
        return;
      }

      const res = await fetch(
        "/api/admin/website-integrations?after=" +
          encodeURIComponent(cursor),

        {
          method: update
            ? "POST"
            : "GET",

          cache: "no-store",

          headers: {
            Authorization:
              "Bearer " + token,

            "Content-Type":
              "application/json"
          },

          body: update
            ? JSON.stringify(update)
            : undefined
        }
      );

      const data = await res.json();

      /* HANDLE ACCESS OR REQUEST FAILURE */

      if (!res.ok) {
        if (res.status === 403) {
          setItems([]);

          setNext("");

          setAfter("");
        }

        setNotice(
          data.error ||
          "Please refresh."
        );

        return;
      }

      /* UPDATE SAVED REVIEW STATUS */

      if (update) {
        setItems(
          old =>
            old.map(
              item =>
                item.job === data.item.job

                  ? data.item

                  : item
            )
        );

        setNotice(
          "Review saved. Live access is unchanged."
        );
      } else {
        setItems(data.items);

        setNext(data.next);

        setAfter(cursor);

        setNotice(
          data.items.length

            ? "Showing designs with external services."

            : "No external services in this batch of website builds."
        );
      }
    } catch {
      setNotice(
        "Unable to confirm the result. Reload this batch."
      );
    } finally {
      setBusy(false);
    }
  }

  /* ========================================
     SUPER ADMIN DASHBOARD
     ======================================== */

  return (
    <section
      className="
        mx-auto
        max-w-5xl
        space-y-5
        p-6
        text-white
      "
    >
      <h1
        className="
          text-3xl
          font-semibold
        "
      >
        Website integrations
      </h1>

      <p>
        Track what each live customer project
        needs. Changing a status does not
        activate a service or release a held
        build.
      </p>

      {/* REVIEW NAVIGATION */}

      <div
        className="
          flex
          flex-wrap
          gap-3
        "
      >
        <button
          disabled={busy}
          className={button}
          onClick={() => request(after)}
        >
          Load reviews
        </button>

        {after && (
          <button
            disabled={busy}
            className={button}
            onClick={() => request("")}
          >
            First batch
          </button>
        )}

        {next && (
          <button
            disabled={busy}
            className={button}
            onClick={() => request(next)}
          >
            Next batch
          </button>
        )}
      </div>

      <p
        role="status"
        className="text-cyan-100"
      >
        {notice}
      </p>

      {/* CUSTOMER WEBSITE PROJECTS */}

      {items.map(item => (
        <article
          key={item.job}

          className="
            space-y-4
            rounded-2xl
            border
            border-cyan-300/20
            bg-slate-950/85
            p-5
          "
        >
          <h2
            className="
              break-all
              font-semibold
            "
          >
            {item.project}
          </h2>

          <p
            className="
              break-all
              text-sm
              text-slate-300
            "
          >
            {item.job}

            {" · "}

            {item.status}
          </p>

          {/* INDIVIDUAL SERVICE REQUIREMENTS */}

          {item.services.map(s => (
            <div
              key={s.id}

              className="
                space-y-2
                border-t
                border-white/10
                pt-4
              "
            >
              <h3
                className="
                  font-semibold
                  text-cyan-200
                "
              >
                {s.title}
              </h3>

              <p>
                {s.setup}
              </p>

              {/* RESEND EMAIL VERIFICATION */}

              {s.id === "email" && (
                <div
                  className="
                    space-y-2
                    rounded-xl
                    bg-slate-900
                    p-4
                  "
                >
                  <p>
                    Check the StockAI-Pro sender
                    in Resend without sending
                    an email.
                  </p>

                  {item.senderCheck && (
                    <p>
                      Last completed check

                      {" · "}

                      {new Date(
                        item.senderCheck.checkedAt
                      ).toLocaleString()}

                      {" · "}

                      {item.senderCheck.domain}

                      {" · "}

                      {item.senderCheck.passed

                        ? "Verified for sending"

                        : "Sending not confirmed"}
                    </p>
                  )}

                  <button
                    type="button"

                    disabled={busy}

                    className={button}

                    onClick={() =>
                      request(after, {
                        job: item.job,

                        digest: item.digest,

                        version: item.version,

                        service: "email",

                        action: "checkSender"
                      })
                    }
                  >
                    Check Resend sender
                  </button>

                  {/* EMAIL DELIVERY TESTING */}

                  {item.senderCheck?.passed &&
                    s.state === "testing" && (
                      <div className="space-y-3">
                        <p>
                          Use Resend’s simulated
                          inbox within an hour
                          of checking the sender.
                          Rechecking the sender
                          starts a new test cycle.
                          No customer data is sent.
                        </p>

                        <div
                          className="
                            flex
                            flex-wrap
                            gap-3
                          "
                        >
                          <button
                            type="button"

                            disabled={busy}

                            className={button}

                            onClick={() =>
                              testEmail(
                                item,
                                "send"
                              )
                            }
                          >
                            Send simulated test
                          </button>

                          <button
                            type="button"

                            disabled={busy}

                            className={button}

                            onClick={() =>
                              testEmail(
                                item,
                                "status"
                              )
                            }
                          >
                            Check test status
                          </button>
                        </div>
                      </div>
                    )}
                </div>
              )}

              {/* INTEGRATION REVIEW STATUS */}

              <label>
                Review status

                <select
                  disabled={busy}

                  className="
                    ml-3
                    rounded-lg
                    bg-slate-900
                    p-2
                  "

                  value={s.state}

                  onChange={e =>
                    request(
                      after,

                      {
                        job: item.job,

                        digest: item.digest,

                        version: item.version,

                        service: s.id,

                        state: e.target.value
                      }
                    )
                  }
                >
                  <option value="pending">
                    Needs review
                  </option>

                  <option value="customer">
                    Waiting for customer
                  </option>

                  <option value="provider">
                    Waiting for provider
                  </option>

                  <option value="development">
                    Development required
                  </option>

                  <option value="testing">
                    Testing required
                  </option>
                </select>
              </label>
            </div>
          ))}
        </article>
      ))}
    </section>
  );
}
