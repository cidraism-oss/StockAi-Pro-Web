"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent
} from "react";

import {
  getMultiFactorResolver,
  signInWithEmailAndPassword,
  type MultiFactorError,
  type MultiFactorResolver
} from "firebase/auth";

import Account from "../../components/Account";

import {
  verifyPortal
} from "../../components/VerificationDialog";

import {
  clientAuth
} from "../../lib/clientAuth";

import {
  smsChallenge,
  finishFactor
} from "../../lib/verificationSms";

/* ==========================================
   STOCKAI-PRO
   UNIVERSAL ACCOUNT SIGN-IN
   ========================================== */

export default function SignIn() {
  const [
    advanced,
    open
  ] = useState(false);

  return advanced ? (
    <FactorLogin
      back={() => open(false)}
    />
  ) : (
    <>
      <Account />

      <button
        className="mx-auto block pb-8 text-cyan-200"
        onClick={() => open(true)}
      >
        Sign in with an enrolled phone or authenticator
      </button>
    </>
  );
}

/* ==========================================
   MULTI-FACTOR SIGN-IN
   ========================================== */

function FactorLogin({
  back
}: {
  back: () => void;
}) {
  const [
    resolver,
    setResolver
  ] = useState<MultiFactorResolver | null>(
    null
  );

  const [
    index,
    select
  ] = useState(0);

  const [
    id,
    sent
  ] = useState("");

  const [
    busy,
    lock
  ] = useState(false);

  const [
    message,
    say
  ] = useState("");

  const box =
    useRef<HTMLDivElement>(null);

  const pending =
    useRef(false);

  const captcha = useRef<
    ReturnType<typeof smsChallenge> | null
  >(null);

  const phone =
    resolver?.hints[index]?.factorId ===
    "phone";

  /* ========================================
     CLEAN UP VERIFICATION CHALLENGES
     ======================================== */

  useEffect(
    () => () =>
      captcha.current?.clear(),
    []
  );

  /* ========================================
     PROCESS CUSTOMER CREDENTIALS
     ======================================== */

  async function submit(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    if (pending.current) {
      return;
    }

    const form = new FormData(
      e.currentTarget
    );

    pending.current = true;

    lock(true);

    say("");

    try {
      const auth = clientAuth();

      if (!auth) {
        throw Error();
      }

      await auth.authStateReady();

      if (auth.currentUser) {
        back();

        return;
      }

      /* ====================================
         FIRST AUTHENTICATION FACTOR
         ==================================== */

      if (!resolver) {
        await verifyPortal(
          null,
          "logout"
        );

        try {
          await signInWithEmailAndPassword(
            auth,

            String(
              form.get("email")
            ).trim(),

            String(
              form.get("password")
            )
          );

          back();
        } catch (error) {
          const err =
            error as MultiFactorError;

          if (
            err?.code !==
            "auth/multi-factor-auth-required"
          ) {
            throw error;
          }

          const next =
            getMultiFactorResolver(
              auth,
              err
            );

          const first =
            next.hints.findIndex(
              h =>
                [
                  "phone",
                  "totp"
                ].includes(h.factorId)
            );

          if (first < 0) {
            throw Error();
          }

          select(first);

          setResolver(next);
        }

      /* ====================================
         REQUEST SMS CHALLENGE
         ==================================== */

      } else if (
        phone &&
        !id
      ) {
        const challenge =
          smsChallenge(
            auth,

            resolver,

            index,

            box.current!
          );

        captcha.current = challenge;

        try {
          sent(
            await challenge.send()
          );

          say(
            "Enter the SMS code."
          );
        } finally {
          challenge.clear();

          captcha.current = null;
        }

      /* ====================================
         COMPLETE SECOND FACTOR
         ==================================== */

      } else {
        await finishFactor(
          resolver,

          index,

          id,

          String(
            form.get("code")
          ).trim()
        );

        back();
      }
    } catch {
      say(
        "Unable to complete this step. Check your details or restart sign-in."
      );
    } finally {
      pending.current = false;

      lock(false);
    }
  }

  /* ========================================
     CUSTOMER SIGN-IN INTERFACE
     ======================================== */

  const input =
    "block w-full rounded-xl bg-slate-950 p-3";

  return (
    <form
      onSubmit={submit}
      className="glass-panel mx-auto my-12 max-w-lg space-y-5 p-7"
    >
      <h1>
        Two-step sign-in
      </h1>

      {!resolver ? (
        <>
          <label>
            Email

            <input
              className={input}
              name="email"
              type="email"
              autoComplete="username"
              required
            />
          </label>

          <label>
            Password

            <input
              className={input}
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </label>
        </>
      ) : (
        <>
          <label>
            Verification method

            <select
              className={input}
              value={index}
              disabled={busy}
              onChange={e => {
                select(
                  Number(e.target.value)
                );

                sent("");

                say("");
              }}
            >
              {resolver.hints.map(
                (h, i) =>
                  [
                    "phone",
                    "totp"
                  ].includes(
                    h.factorId
                  ) && (
                    <option
                      key={h.uid}
                      value={i}
                    >
                      {h.factorId === "phone"
                        ? "SMS"
                        : "Authenticator"
                      }

                      {" "}

                      {i + 1}

                      {" "}

                      {h.displayName}
                    </option>
                  )
              )}
            </select>
          </label>

          {phone && !id ? (
            <p>
              Send a code to your enrolled phone.
              Complete the security check when
              prompted.
            </p>
          ) : (
            <label>
              Six-digit code

              <input
                key={index}
                className={input}
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                required
              />
            </label>
          )}
        </>
      )}

      {/* FIREBASE RECAPTCHA CONTAINER */}

      <div ref={box} />

      {/* VERIFICATION STATUS */}

      <p role="status">
        {message}
      </p>

      {/* SUBMIT VERIFICATION */}

      <button
        disabled={busy}
      >
        {busy
          ? "Please wait…"
          : !resolver
            ? "Continue"
            : phone && !id
              ? "Send SMS"
              : "Verify"
        }
      </button>

      <button
        type="button"
        className="ml-4 text-cyan-200"
        onClick={back}
      >
        Back to sign-in
      </button>
    </form>
  );
}
