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
   CUSTOMER WEBSITE PAYMENT RETURN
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
};

/* ==========================================
   AUTOMATED PAYMENT CONFIRMATION PAGE
   ========================================== */

export default function PaymentReturn() {
  const [result, set] = useState<Result>({
    state: "checking"
  });

  const [attempt, retry] = useState(0);

  /* ========================================
     IDENTIFY RETURNING TRANSACTION
     ======================================== */

  useEffect(() => {
    const params = new URLSearchParams(
      window.location.search
    );

    const refs = params.getAll(
      "reference"
    );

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
        /* CANCEL ANY PREVIOUS VERIFICATION */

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
          auth.currentUser?.uid === user.uid;

        set({
          state: "checking"
        });

        try {
          /* ==================================
             RETRIEVE AUTHENTICATION TOKEN
             ================================== */

          const token =
            await user.getIdToken();

          if (!active()) return;

          /* ==================================
             REQUEST SERVER-SIDE VERIFICATION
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

          /* ==================================
             VERIFY CONFIRMATION RESPONSE
             ================================== */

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

          /* VERIFIED CUSTOMER PAYMENT */

          set({
            state: data.mode,

            id: data.id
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

    /* ======================================
       CLEAN UP VERIFICATION REQUESTS
       ====================================== */

    return () => {
      current?.abort();

      stop();
    };
  }, [attempt]);

  /* ========================================
     CUSTOMER PAYMENT INTERFACE
     ======================================== */

  return (
    <section className="mx-auto my-16 max-w-xl space-y-5 rounded-2xl border border-cyan-800 bg-slate-950/90 p-8 text-white">
      <div
        role="status"
        className="space-y-3"
      >
        {/* PAYMENT CONFIRMATION HEADING */}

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

        {/* CUSTOMER BRIEF REFERENCE */}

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

      {/* MANUAL VERIFICATION RECOVERY */}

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

      {/* RETURN TO CUSTOMER BRIEF */}

      <a
        href="/brief"
        className="block text-cyan-200 underline"
      >
        Return to my brief
      </a>
    </section>
  );
}
