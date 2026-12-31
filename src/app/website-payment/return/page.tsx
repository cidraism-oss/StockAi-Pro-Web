"use client";

import {
  useEffect,
  useRef,
  useState
} from "react";

import {
  onAuthStateChanged
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

/* ==========================================
   STOCKAI-PRO
   PAYMENT, BUILD AND WEBSITE HANDOVER
   ========================================== */

type Customer = {
  id: string;
  uid: string;
};

type Payment =
  | {
      state: "checking" | "signin" | "error";
      message?: string;
    }
  | (Customer & {
      state: "live" | "test";
    });

type Domain = {
  routing?: {
    check: string;

    records?: {
      name: string;
      type: string;
      value: string;
    }[];
  };

  kind: "existing" | "subdomain";

  state: string;

  host?: string;

  txt?: string;
};

type Build = {
  registration?: {
    host: string;
    status: string;
    managed: boolean;
    dns: string | null;
  } | null;

  state: string;

  stage: string;

  progress: number;

  message: string;

  etaSeconds: number | null;

  pagesTotal: number | null;

  pagesChecked: number | null;

  checkedAt: number;

  validUntil: number | null;

  pollAfterMs: number;

  url: string | null;
};

const button =
  "inline-block rounded-xl bg-cyan-300 px-5 py-3 font-semibold text-slate-950";

const link =
  "text-cyan-200 underline underline-offset-4";

/* ==========================================
   AUTHENTICATED CUSTOMER API
   ========================================== */

async function portal(
  path: string,
  uid: string,
  signal: AbortSignal,
  body?: object
) {
  const user =
    clientAuth()?.currentUser;

  if (
    !user ||
    user.uid !== uid
  ) {
    throw Error(
      "Sign in again with the purchasing account."
    );
  }

  const token =
    await user.getIdToken();

  signal.throwIfAborted();

  if (
    clientAuth()?.currentUser?.uid !== uid
  ) {
    throw Error(
      "Account changed."
    );
  }

  const response = await fetch(
    "/api/portal/" + path,
    {
      method:
        body ? "POST" : "GET",

      cache:
        "no-store",

      signal:
        AbortSignal.any([
          signal,
          AbortSignal.timeout(20000)
        ]),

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

  const data = await response.json();

  signal.throwIfAborted();

  if (
    clientAuth()?.currentUser?.uid !== uid
  ) {
    throw Error(
      "Account changed."
    );
  }

  if (!response.ok) {
    throw Error(
      data.error ||
      data.message ||
      "Please try again."
    );
  }

  return data;
}

/* ==========================================
   CUSTOMER DOMAIN MANAGEMENT
   ========================================== */

function DomainSetup({
  registered,
  id,
  uid,
  verified,
  refresh
}: Customer & {
  verified: boolean;
  registered: boolean;
  refresh: () => void;
}) {
  const [info, setInfo] =
    useState<Domain>();

  const [busy, lock] =
    useState(true);

  const [error, warn] =
    useState("");

  const [request, send] =
    useState<{
      host?: string;
    }>({});

  useEffect(() => {
    const c = new AbortController();

    lock(true);

    warn("");

    const body =
      request.host === undefined
        ? {
            id,

            action: "status"
          }
        : {
            id,

            action: "save",

            host: request.host,

            confirm: true
          };

    portal(
      "website-domain",
      uid,
      c.signal,
      body
    )
      .then((data) => {
        if (!c.signal.aborted) {
          setInfo(data);

          if (
            request.host !== undefined
          ) {
            refresh();
          }
        }
      })
      .catch((e) => {
        if (!c.signal.aborted) {
          warn(
            e.message ||
            "Check your address and try again."
          );
        }
      })
      .finally(() => {
        if (!c.signal.aborted) {
          lock(false);
        }
      });

    return () => c.abort();
  }, [
    id,
    uid,
    request,
    refresh
  ]);

  const locked =
    verified ||
    (
      info &&
      ![
        "needs_hostname",
        "pending_dns"
      ].includes(info.state)
    );

  return (
    <section className="space-y-3 border-t border-cyan-900 pt-5">
      <h2 className="text-xl font-semibold text-cyan-100">
        Your website address
      </h2>

      <p role="status">
        {busy
          ? "Checking your address…"
          : error}
      </p>

      {info?.host && (
        <p className="break-all">
          {info.host}
        </p>
      )}

      {info?.routing &&
        info.routing.check !== "matched" && (
          <div className="space-y-2 break-all">
            <p>
              Point your domain to the hosting
              addresses below. Keep the ownership
              TXT record in place.
            </p>

            {info.routing.records?.map(
              (record) => (
                <p key={record.value}>
                  {record.type}
                  {" · "}
                  {record.name}
                  {" · "}
                  {record.value}
                </p>
              )
            ) ?? (
              <p>
                Contact support to confirm
                hosting addresses.
              </p>
            )}
          </div>
        )}

      {locked ? (
        <p>
          Domain selection locked.
        </p>
      ) : (
        <>
          {info?.kind === "subdomain" &&
            info.state === "pending_dns" && (
              <p>
                Address reserved. We’ll handle
                DNS setup before publication.
              </p>
            )}

          {!registered &&
            info?.kind === "existing" && (
              <form
                key={info.host ?? "new"}
                className="space-y-3"
                onSubmit={(e) => {
                  e.preventDefault();

                  send({
                    host: String(
                      new FormData(
                        e.currentTarget
                      ).get("host") ?? ""
                    ).trim()
                  });
                }}
              >
                <label className="block">
                  Enter the exact address you
                  want customers to visit

                  <input
                    className="mt-2 block w-full rounded-lg bg-slate-800 p-3"
                    required
                    name="host"
                    autoCapitalize="none"
                    spellCheck={false}
                    maxLength={240}
                    disabled={busy}
                    placeholder="www.yourcompany.co.za"
                    defaultValue={info.host}
                  />
                </label>

                <label className="block">
                  <input
                    type="checkbox"
                    required
                    disabled={busy}
                  />{" "}
                  I control the DNS settings
                  for this address.
                </label>

                <button
                  disabled={busy}
                  className={button}
                >
                  Save website address
                </button>
              </form>
            )}

          {info?.txt && (
            <div className="space-y-2 break-all rounded-xl bg-slate-900 p-4">
              <p>
                To prove ownership, add this
                TXT record with your DNS provider.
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
                Leave existing website records
                in place. Verification is pending.
              </p>
            </div>
          )}
        </>
      )}

      <button
        disabled={busy}
        className={link}
        onClick={() => {
          send({});

          refresh();
        }}
      >
        Refresh address
      </button>
    </section>
  );
}

/* ==========================================
   WEBSITE BUILD PROGRESS PANEL
   ========================================== */

function BuildPanel({
  id,
  uid
}: Customer) {
  const [build, update] =
    useState<Build>();

  const [error, warn] =
    useState(false);

  const [attempt, retry] =
    useState(0);

  const [now, tick] =
    useState(Date.now);

  const [refresh] = useState(
    () => () => retry((n) => n + 1)
  );

  const dialog =
    useRef<HTMLDialogElement>(null);

  const shown =
    useRef(false);

  /* ========================================
     COUNTDOWN CLOCK AND DEVICE RESUME
     ======================================== */

  useEffect(() => {
    const timer = window.setInterval(
      () => tick(Date.now()),
      1000
    );

    const resume = () => {
      if (!document.hidden) {
        tick(Date.now());

        refresh();
      }
    };

    document.addEventListener(
      "visibilitychange",
      resume
    );

    return () => {
      clearInterval(timer);

      document.removeEventListener(
        "visibilitychange",
        resume
      );
    };
  }, [refresh]);

  /* ========================================
     AUTOMATIC BUILD PROGRESS UPDATES
     ======================================== */

  useEffect(() => {
    const c = new AbortController();

    let timer: number;

    async function poll() {
      let delay = 15000;

      try {
        const start = Date.now();

        const data: Build = await portal(
          "website-build-status?id=" +
            encodeURIComponent(id),

          uid,

          c.signal
        );

        if (c.signal.aborted) return;

        if (
          !Number.isInteger(data.progress) ||

          data.progress < 0 ||

          data.progress > 100 ||

          !Number.isFinite(data.checkedAt) ||

          typeof data.message !== "string" ||

          (
            data.progress === 100
          ) !== (
            data.state === "live"
          )
        ) {
          throw Error();
        }

        delay = Math.max(
          5000,

          Math.min(
            30000,

            Number(data.pollAfterMs) ||
              10000
          )
        );

        let expiry = null;

        /* VERIFY SUCCESSFUL WEBSITE LAUNCH */

        if (data.state === "live") {
          if (
            !data.url ||

            !/^https:\/\/[a-z0-9.-]+\/$/.test(
              data.url
            ) ||

            !data.validUntil ||

            !Number.isSafeInteger(
              data.validUntil
            )
          ) {
            throw Error();
          }

          expiry =
            start +
            data.validUntil -
            data.checkedAt;

          if (expiry <= Date.now()) {
            throw Error();
          }

          delay = Math.max(
            1000,

            Math.min(
              delay,

              expiry -
                Date.now() -
                2000
            )
          );
        }

        tick(Date.now());

        update({
          ...data,

          checkedAt:
            start,

          validUntil:
            expiry
        });

        warn(false);
      } catch {
        if (!c.signal.aborted) {
          update(undefined);

          warn(true);
        }
      } finally {
        if (!c.signal.aborted) {
          timer = window.setTimeout(
            poll,
            delay
          );
        }
      }
    }

    void poll();

    return () => {
      c.abort();

      clearTimeout(timer);
    };
  }, [
    id,
    uid,
    attempt
  ]);

  /* ========================================
     VERIFIED WEBSITE URL
     ======================================== */

  const url =
    build?.state === "live" &&
    build.validUntil &&
    build.validUntil > now
      ? build.url
      : null;

  const pending =
    !build ||
    (
      build.state === "live" &&
      !url
    );

  /* ========================================
     ESTIMATED REMAINING TIME
     ======================================== */

  const seconds =
    build?.etaSeconds &&
    build.state === "building"
      ? Math.ceil(
          build.etaSeconds -
          (now - build.checkedAt) / 1000
        )
      : 0;

  const time =
    seconds > 0
      ? Math.floor(seconds / 60) +
        ":" +
        String(seconds % 60).padStart(
          2,
          "0"
        )
      : build?.state === "building"
        ? "Calculating…"
        : "Waiting";

  const verified =
    !!build &&
    [
      "runtime",
      "runtime_review",
      "https",
      "routing",
      "availability",
      "live"
    ].includes(build.stage);

  /* ========================================
     AUTOMATIC COMPLETION POPUP
     ======================================== */

  useEffect(() => {
    if (
      url &&
      !shown.current &&
      dialog.current
    ) {
      dialog.current.showModal();

      shown.current = true;
    }

    if (!url) {
      dialog.current?.close();
    }
  }, [url]);

  /* ========================================
     CUSTOMER WEBSITE HANDOVER
     ======================================== */

  const opening =
    useRef<AbortController | null>(null);

  const [busy, lock] =
    useState(false);

  const [notice, notify] =
    useState("");

  useEffect(() => {
    return () => {
      opening.current?.abort();
    };
  }, [id, uid]);

  async function visit() {
    /* PREVENT DUPLICATE HANDOVER REQUESTS */

    if (
      opening.current ||
      !url
    ) {
      return;
    }

    if (
      !build?.validUntil ||
      Date.now() >= build.validUntil
    ) {
      tick(Date.now());

      refresh();

      return;
    }

    const c = new AbortController();

    opening.current = c;

    lock(true);

    notify("");

    try {
      /* REGISTER CUSTOMER HANDOVER */

      const result = await portal(
        "website-handover",

        uid,

        c.signal,

        {
          id,

          confirm: true
        }
      );

      if (
        c.signal.aborted ||

        clientAuth()?.currentUser?.uid !== uid
      ) {
        return;
      }

      /* VERIFY SERVER APPROVED DESTINATION */

      if (
        result.accepted !== true ||
        result.url !== url
      ) {
        throw Error(
          "We couldn’t verify this address. Please try again."
        );
      }

      /* OPEN CUSTOMER WEBSITE */

      const destination =
        document.createElement("a");

      destination.href = url;

      destination.rel =
        "noreferrer";

      destination.referrerPolicy =
        "no-referrer";

      destination.click();
    } catch (e) {
      if (!c.signal.aborted) {
        notify(
          e instanceof Error
            ? e.message
            : "Please try again."
        );

        refresh();
      }
    } finally {
      opening.current = null;

      if (!c.signal.aborted) {
        lock(false);
      }
    }
  }

  /* ========================================
     SUCCESSFUL WEBSITE HANDOVER INTERFACE
     ======================================== */

  const handover = url && (
    <div className="space-y-4 text-center">
      <p className="text-sm font-semibold uppercase tracking-widest text-cyan-300">
        100% complete
      </p>

      <h2 className="text-3xl font-semibold">
        Congratulations! Your website is now live.
      </h2>

      <p className="break-all text-slate-300">
        {url}
      </p>

      <button
        type="button"
        className={button}
        disabled={busy}
        onClick={visit}
      >
        {busy
          ? "Opening your website…"
          : "Take me to my website"}
      </button>

      {notice && (
        <p
          role="alert"
          className="text-amber-200"
        >
          {notice}
        </p>
      )}
    </div>
  );

  /* ========================================
     CUSTOMER BUILD PROGRESS INTERFACE
     ======================================== */

  return (
    <>
      <div className="rounded-2xl border border-cyan-400/30 bg-slate-900/80 p-5">
        {handover ||
          (
            pending ? (
              <p role="status">
                {error
                  ? "We couldn’t refresh your build. We’ll try again automatically."
                  : "Checking your website’s progress…"}
              </p>
            ) : (
              build && (
                <>
                  <h2 className="text-xl font-semibold">
                    {build.state === "paused"
                      ? "Website processing is paused"
                      : build.state === "held"
                        ? "Your build needs attention"
                        : build.stage === "payment"
                          ? "Preparing your website"
                          : "Your website build has started"}
                  </h2>

                  {/* BUILD PERCENTAGE AND CLOCK */}

                  <div className="my-5 flex flex-wrap items-end justify-between gap-4">
                    <strong className="text-5xl tabular-nums text-cyan-200">
                      {build.progress}%
                    </strong>

                    <div className="text-right text-sm text-slate-300">
                      Estimated time left

                      <div className="mt-1 flex items-center justify-end gap-2 text-lg tabular-nums text-white">
                        <svg
                          aria-hidden="true"
                          width="20"
                          height="20"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                        >
                          <circle
                            cx="12"
                            cy="12"
                            r="9"
                          />

                          <path d="M12 6v6l4 2" />
                        </svg>

                        {time}
                      </div>
                    </div>
                  </div>

                  {/* ANIMATED PROGRESS BAR */}

                  <div
                    role="progressbar"
                    aria-label="Website build"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={build.progress}
                    className="h-3 overflow-hidden rounded-full bg-slate-700"
                  >
                    <div
                      style={{
                        width:
                          build.progress + "%"
                      }}
                      className="h-full rounded-full bg-gradient-to-r from-indigo-500 via-sky-400 to-cyan-200 transition-all duration-700 motion-reduce:transition-none"
                    />
                  </div>

                  {/* CURRENT ENGINE ACTIVITY */}

                  <p
                    className="mt-4 text-cyan-100"
                    role="status"
                  >
                    {build.message}
                  </p>

                  {/* WEBSITE PAGE STATISTICS */}

                  {build.pagesTotal !== null &&
                    build.pagesChecked !== null && (
                      <p className="mt-2 text-sm text-slate-300">
                        Pages checked ·{" "}
                        {build.pagesChecked} of{" "}
                        {build.pagesTotal}
                      </p>
                    )}
                </>
              )
            )
          )}

        {!url && (
          <button
            className={link + " mt-4"}
            onClick={refresh}
          >
            Refresh progress
          </button>
        )}
      </div>

      {/* SUCCESSFUL WEBSITE LAUNCH POPUP */}

      <dialog
        ref={dialog}
        aria-label="Website launch"
        className="m-auto w-11/12 max-w-md rounded-2xl border border-cyan-400/50 bg-slate-950 p-7 text-white backdrop:bg-black/80"
      >
        {handover}

        <button
          className={link + " mt-5 w-full"}
          onClick={() =>
            dialog.current?.close()
          }
        >
          Close
        </button>
      </dialog>

      {/* EXISTING CUSTOMER DOMAIN MANAGEMENT */}

      {build?.registration && (
        <section className="rounded-xl border border-cyan-900 p-4">
          <h2>
            Domain · {build.registration.host}
          </h2>

          {build.registration.status ===
          "awaiting_details" ? (
            <a
              className={link}
              href="/customer-portal#domain-registration"
            >
              Complete your domain registration
            </a>
          ) : (
            <p>
              Registration ·{" "}
              {build.registration.status}

              {build.registration.managed
                ? " · Managed DNS"
                : ""}
            </p>
          )}
        </section>
      )}

      {build &&
        (
          !build.registration ||
          (
            build.registration.status ===
              "registered" &&
            !build.registration.managed
          )
        ) && (
          <DomainSetup
            key={build.stage}
            registered={!!build.registration}
            id={id}
            uid={uid}
            verified={verified}
            refresh={refresh}
          />
        )}
    </>
  );
}

/* ==========================================
   AUTOMATED PAYSTACK RETURN PAGE
   ========================================== */

export default function PaymentReturn() {
  const [result, set] =
    useState<Payment>({
      state: "checking"
    });

  const [attempt, retry] =
    useState(0);

  useEffect(() => {
    const params =
      new URLSearchParams(
        window.location.search
      );

    const refs =
      params.getAll("reference");

    const reference = refs[0];

    /* PREVENT CONFLICTING PAYMENT REFERENCES */

    if (
      refs.length !== 1 ||

      !reference ||

      params.getAll("trxref").some(
        (value) => value !== reference
      )
    ) {
      set({
        state: "error",

        message:
          "Invalid payment link. Check payment status from your brief."
      });

      return;
    }

    const auth = clientAuth();

    if (!auth) {
      set({
        state: "error",

        message:
          "Sign-in service unavailable. Please try again."
      });

      return;
    }

    let current:
      AbortController | undefined;

    const stop = onAuthStateChanged(
      auth,

      async (user) => {
        current?.abort();

        if (!user) {
          set({
            state: "signin"
          });

          return;
        }

        const c =
          new AbortController();

        current = c;

        set({
          state: "checking"
        });

        try {
          /* VERIFY CUSTOMER PAYMENT */

          const data = await portal(
            "website-payment/return",

            user.uid,

            c.signal,

            {
              reference
            }
          );

          if (
            c.signal.aborted ||

            auth.currentUser?.uid !== user.uid
          ) {
            return;
          }

          if (
            data.verified !== true ||

            ![
              "live",
              "test"
            ].includes(data.mode) ||

            data.id !==
              "brief-" +
              reference.slice(12, 76)
          ) {
            throw Error(
              data.message ||
              "Payment could not be confirmed."
            );
          }

          set({
            state: data.mode,

            id: data.id,

            uid: user.uid
          });
        } catch (e) {
          if (
            !c.signal.aborted &&
            auth.currentUser?.uid === user.uid
          ) {
            set({
              state: "error",

              message:
                e instanceof Error
                  ? e.message
                  : "Check again later."
            });
          }
        }
      }
    );

    return () => {
      current?.abort();

      stop();
    };
  }, [attempt]);

  /* ========================================
     PAYMENT CONFIRMATION INTERFACE
     ======================================== */

  return (
    <section className="mx-auto my-12 w-full max-w-2xl space-y-6 rounded-3xl border border-cyan-800 bg-slate-950/90 p-5 text-white shadow-2xl backdrop-blur-md sm:p-8">
      <div
        role="status"
        className="space-y-3"
      >
        <p className="text-xs font-semibold uppercase tracking-widest text-cyan-300">
          StockAI-Pro · Website
        </p>

        <h1 className="text-3xl font-semibold">
          {result.state === "live"
            ? "Thank you for your purchase!"
            : result.state === "test"
              ? "Test payment verified"
              : result.state === "signin"
                ? "Sign in to confirm payment"
                : result.state === "error"
                  ? "Payment not confirmed"
                  : "Checking your payment…"}
        </h1>

        {result.state === "test" && (
          <p>
            This test transaction does not start
            a live build.
          </p>
        )}

        {result.state === "signin" && (
          <p>
            <a
              className={link}
              href="/signin"
              target="_blank"
              rel="noopener noreferrer"
            >
              Sign in in a new tab
            </a>{" "}
            with the purchasing account,
            then return here.
          </p>
        )}

        {result.state === "error" && (
          <p>
            {result.message} Please do not pay
            again while checking.
          </p>
        )}
      </div>

      {/* VERIFIED CUSTOMER BUILD TRACKING */}

      {result.state === "live" && (
        <BuildPanel
          key={result.id + result.uid}
          id={result.id}
          uid={result.uid}
        />
      )}

      {/* PAYMENT VERIFICATION RETRY */}

      {(
        result.state === "error" ||
        result.state === "signin"
      ) && (
        <button
          className={button}
          onClick={() => {
            set({
              state: "checking"
            });

            retry((n) => n + 1);
          }}
        >
          Check again
        </button>
      )}

      {/* ORIGINAL CUSTOMER BRIEF REFERENCE */}

      {"id" in result && (
        <p className="break-all text-xs text-slate-400">
          Brief reference · {result.id}
        </p>
      )}

      <a
        href="/brief"
        className={link + " block"}
      >
        Return to my brief
      </a>
    </section>
  );
}
