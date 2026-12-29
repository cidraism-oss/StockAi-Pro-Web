"use client";

import {
  useEffect,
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
   WEBSITE PAYMENT AND DOMAIN CONFIRMATION
   ========================================== */

type Result = {
  state:
    | "checking"
    | "signin"
    | "error"
    | "live"
    | "test";

  message?: string;

  id?: string;

  uid?: string;
};

type Domain = {
  kind:
    | "existing"
    | "subdomain";

  state: string;

  host?: string;

  txt?: string;
};

/* ==========================================
   CUSTOMER WEBSITE DOMAIN SETUP
   ========================================== */

function DomainSetup({
  id,
  uid
}: {
  id: string;
  uid: string;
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

  /* ========================================
     RETRIEVE OR UPDATE CUSTOMER DOMAIN
     ======================================== */

  useEffect(() => {
    const controller =
      new AbortController();

    async function run() {
      lock(true);

      warn("");

      try {
        const user =
          clientAuth()?.currentUser;

        if (
          !user ||
          user.uid !== uid
        ) {
          throw Error(
            "Sign in again."
          );
        }

        const token =
          await user.getIdToken();

        if (
          controller.signal.aborted ||

          clientAuth()?.currentUser?.uid !==
            uid
        ) {
          return;
        }

        /* ====================================
           SUBMIT AUTHENTICATED DOMAIN REQUEST
           ==================================== */

        const response = await fetch(
          "/api/portal/website-domain",

          {
            method: "POST",

            cache: "no-store",

            signal:
              controller.signal,

            headers: {
              Authorization:
                "Bearer " + token,

              "Content-Type":
                "application/json"
            },

            body: JSON.stringify(
              request.host === undefined
                ? {
                    id,

                    action:
                      "status"
                  }
                : {
                    id,

                    action:
                      "save",

                    host:
                      request.host,

                    confirm:
                      true
                  }
            )
          }
        );

        const data =
          await response.json();

        if (
          controller.signal.aborted ||

          clientAuth()?.currentUser?.uid !==
            uid
        ) {
          return;
        }

        if (!response.ok) {
          throw Error(
            data.error ||
            "Check domain setup."
          );
        }

        setInfo(data);
      } catch (e) {
        if (!controller.signal.aborted) {
          warn(
            e instanceof Error
              ? e.message
              : "Please retry."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          lock(false);
        }
      }
    }

    void run();

    return () => controller.abort();
  }, [id, uid, request]);

  /* ========================================
     DOMAIN MANAGEMENT INTERFACE
     ======================================== */

  return (
    <section className="space-y-3 border-t border-cyan-800 pt-5">
      <h2 className="text-xl font-semibold text-cyan-200">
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

      {/* AUTOMATIC STOCKAI-PRO SUBDOMAIN */}

      {info?.kind === "subdomain" &&
        info.state === "pending_dns" && (
          <p>
            Address reserved. We’ll handle
            DNS setup before publication.
          </p>
        )}

      {/* CUSTOMER-OWNED WEBSITE DOMAIN */}

      {info?.kind === "existing" &&
        [
          "needs_hostname",
          "pending_dns"
        ].includes(info.state) && (
          <form
            key={info.host ?? "new"}

            className="space-y-3"

            onSubmit={(e) => {
              e.preventDefault();

              const host = String(
                new FormData(
                  e.currentTarget
                ).get("host") ?? ""
              );

              send({
                host
              });
            }}
          >
            <label className="block">
              Enter the exact address you
              want customers to visit

              <input
                className="mt-2 block w-full rounded bg-slate-800 p-3"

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
              className="rounded bg-cyan-300 px-4 py-2 text-black"
            >
              Save website address
            </button>
          </form>
        )}

      {/* DOMAIN OWNERSHIP VERIFICATION */}

      {info?.txt && (
        <div className="space-y-2 break-all rounded bg-slate-900 p-4">
          <p>
            To prove ownership, add this TXT
            record with your DNS provider.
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

      {/* LOCKED DOMAIN PROTECTION */}

      {info &&
        ![
          "needs_hostname",
          "pending_dns"
        ].includes(info.state) && (
          <p>
            Domain selection locked.
          </p>
        )}

      {/* REFRESH DOMAIN STATUS */}

      <button
        disabled={busy}
        className="text-cyan-200 underline"
        onClick={() => send({})}
      >
        Refresh address
      </button>
    </section>
  );
}

/* ==========================================
   AUTOMATED PAYSTACK RETURN PAGE
   ========================================== */

export default function PaymentReturn() {
  const [result, set] = useState<Result>({
    state: "checking"
  });

  const [attempt, retry] =
    useState(0);

  /* ========================================
     IDENTIFY RETURNING PAYMENT TRANSACTION
     ======================================== */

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
        (v) => v !== reference
      )
    ) {
      set({
        state: "error",

        message:
          "Invalid payment link. Check payment status from your brief."
      });

      return;
    }

    /* ======================================
       RESTORE CUSTOMER AUTHENTICATION
       ====================================== */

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

        const controller =
          new AbortController();

        current = controller;

        const active = () =>
          !controller.signal.aborted &&

          auth.currentUser?.uid ===
            user.uid;

        set({
          state: "checking"
        });

        try {
          /* RETRIEVE CUSTOMER TOKEN */

          const token =
            await user.getIdToken();

          if (!active()) return;

          /* ==================================
             AUTOMATED PAYMENT VERIFICATION
             ================================== */

          const response = await fetch(
            "/api/portal/website-payment/return",

            {
              method: "POST",

              cache: "no-store",

              signal:
                controller.signal,

              headers: {
                Authorization:
                  "Bearer " + token,

                "Content-Type":
                  "application/json"
              },

              body: JSON.stringify({
                reference
              })
            }
          );

          const data =
            await response.json();

          if (!active()) return;

          /* VERIFY SERVER PAYMENT RESPONSE */

          if (
            !response.ok ||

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

          /* STORE VERIFIED CUSTOMER IDENTITY */

          set({
            state:
              data.mode,

            id:
              data.id,

            uid:
              user.uid
          });
        } catch (e) {
          if (active()) {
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

    /* CLEAN UP VERIFICATION REQUESTS */

    return () => {
      current?.abort();

      stop();
    };
  }, [attempt]);

  /* ========================================
     CUSTOMER PAYMENT CONFIRMATION INTERFACE
     ======================================== */

  return (
    <section className="mx-auto my-16 max-w-xl space-y-5 rounded-2xl border border-cyan-800 bg-slate-950/90 p-8 text-white">
      <div
        role="status"
        className="space-y-3"
      >
        <h1 className="text-2xl font-semibold text-cyan-200">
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

        {/* SUCCESSFUL LIVE PAYMENT */}

        {result.state === "live" && (
          <p>
            Payment verified. Your website
            is awaiting development.
          </p>
        )}

        {/* SUCCESSFUL TEST PAYMENT */}

        {result.state === "test" && (
          <p>
            This test transaction does not
            start a live build.
          </p>
        )}

        {/* ORIGINAL CUSTOMER BRIEF REFERENCE */}

        {result.id && (
          <p className="break-all text-sm">
            Brief reference · {result.id}
          </p>
        )}

        {/* CUSTOMER SIGN-IN RECOVERY */}

        {result.state === "signin" && (
          <p>
            <a
              className="text-cyan-200 underline"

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

        {/* PAYMENT VERIFICATION FAILURE */}

        {result.state === "error" && (
          <p>
            {result.message} Please do not
            pay again while checking.
          </p>
        )}
      </div>

      {/* PAYMENT VERIFICATION RETRY */}

      {(
        result.state === "error" ||

        result.state === "signin"
      ) && (
        <button
          className="rounded bg-cyan-300 px-4 py-2 text-black"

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

      {/* VERIFIED LIVE CUSTOMER DOMAIN SETUP */}

      {result.state === "live" &&
        result.id &&
        result.uid && (
          <DomainSetup
            key={result.id + result.uid}

            id={result.id}

            uid={result.uid}
          />
        )}

      {/* RETURN TO ORIGINAL CUSTOMER BRIEF */}

      <a
        href="/brief"
        className="block text-cyan-200 underline"
      >
        Return to my brief
      </a>
    </section>
  );
}
