"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent
} from "react";

import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  sendEmailVerification,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

import VerificationDialog, {
  leavePortal,
  verifyPortal
} from "@/components/VerificationDialog";

const field =
  "mt-2 w-full rounded-xl border border-white/20 bg-black/40 p-3";

const button =
  "w-full rounded-xl bg-cyan-300 p-3 font-semibold text-slate-950 disabled:opacity-50";

export default function WebsiteSetup() {
  const [id, setId] =
    useState("");

  const [user, setUser] =
    useState<User | null>(null);

  const [busy, lock] =
    useState(false);

  const [verify, challenge] =
    useState(false);

  const [message, say] =
    useState(
      "Checking your invitation link…"
    );

  const pending = useRef(false);

  useEffect(() => {
    const key = new URLSearchParams(
      window.location.search
    ).get("invite") || "";

    if (!/^[a-f0-9]{64}$/.test(key)) {
      say(
        "Open the complete invitation link in your purchase email."
      );

      return;
    }

    const auth = clientAuth();

    if (!auth) {
      say(
        "Sign-in is unavailable. Please try again later."
      );

      return;
    }

    return onAuthStateChanged(
      auth,

      current => {
        setId(key);

        setUser(current);

        challenge(false);

        say("");
      }
    );
  }, []);

  async function run(
    action: string,
    form?: FormData
  ) {
    const auth = clientAuth();

    if (
      !auth ||
      pending.current ||
      !id
    ) {
      return;
    }

    pending.current = true;

    lock(true);

    say("");

    try {
      if (!user) {
        const email = String(
          form?.get("email") || ""
        ).trim();

        if (!email) {
          say(
            "Enter your purchase email first."
          );

          return;
        }

        if (action === "reset") {
          await sendPasswordResetEmail(
            auth,
            email
          ).catch(e => {
            if (
              e.code !== "auth/user-not-found"
            ) {
              throw e;
            }
          });

          say(
            "If registered, check your inbox, set your password and return here to sign in."
          );
        } else {
          await verifyPortal(
            null,
            "logout"
          );

          await signInWithEmailAndPassword(
            auth,

            email,

            String(
              form?.get("password") || ""
            )
          );
        }

        return;
      }

      if (action === "switch") {
        await leavePortal(auth);

        return;
      }

      await user.reload();

      if (
        auth.currentUser?.uid !== user.uid
      ) {
        throw Error();
      }

      if (!user.emailVerified) {
        if (action === "resend") {
          await sendEmailVerification(user);
        }

        say(
          "Verify your purchase email before completing setup."
        );

        return;
      }

      const verification =
        await verifyPortal(
          user,
          "status"
        );

      if (!verification.verified) {
        challenge(true);

        return;
      }

      const token =
        await user.getIdToken();

      const res = await fetch(
        "/api/portal/website-invitation",

        {
          method: "POST",

          cache: "no-store",

          redirect: "error",

          referrerPolicy: "no-referrer",

          headers: {
            Authorization:
              "Bearer " + token,

            "Content-Type":
              "application/json"
          },

          body: JSON.stringify({
            id,
            confirm: true
          })
        }
      );

      const result = await res.json();

      if (
        !res.ok ||
        result.accepted !== true
      ) {
        say(
          result.error ||
          "Check your invitation and sign-in."
        );

        return;
      }

      if (
        auth.currentUser?.uid === user.uid
      ) {
        window.location.replace(
          "/customer-portal"
        );
      }
    } catch {
      say(
        user
          ? "Please sign in again and retry."
          : "Check your email and password or try again later."
      );
    } finally {
      pending.current = false;

      lock(false);
    }
  }

  function submit(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    const action = (
      e.nativeEvent as SubmitEvent
    ).submitter?.getAttribute(
      "value"
    ) || "continue";

    void run(
      action,

      new FormData(
        e.currentTarget
      )
    );
  }

  return (
    <section className="mx-auto my-16 max-w-md rounded-3xl border border-cyan-300/20 bg-slate-950/85 p-7 text-white shadow-xl backdrop-blur">
      <p className="text-sm font-semibold tracking-widest text-cyan-300">
        STOCKAI-PRO
      </p>

      <h1 className="mt-3 mb-6 text-3xl font-bold">
        Set up your portal
      </h1>

      {id && (
        verify && user ? (
          <VerificationDialog
            key={user.uid}

            user={user}

            cancel={() =>
              void run("switch")
            }

            done={() => {
              challenge(false);

              say(
                "Browser verified. Confirm your account to finish setup."
              );
            }}
          />
        ) : (
          <form
            method="post"
            onSubmit={submit}
          >
            <fieldset
              disabled={busy}
              className="space-y-5"
            >
              {user ? (
                <>
                  <p className="break-words">
                    Signed in as {user.email}.
                    Confirm this is the account
                    you used to buy your website.
                  </p>

                  <button
                    value="accept"
                    className={button}
                  >
                    Finish setup and open dashboard
                  </button>

                  {!user.emailVerified && (
                    <button value="resend">
                      Resend verification email
                    </button>
                  )}

                  <button
                    value="switch"
                    className="text-cyan-200 underline"
                  >
                    Use another account
                  </button>
                </>
              ) : (
                <>
                  <p>
                    Use the same email and password
                    you used to purchase your website.
                  </p>

                  <label className="block">
                    Email

                    <input
                      className={field}
                      name="email"
                      type="email"
                      autoComplete="username"
                      required
                    />
                  </label>

                  <label className="block">
                    Password

                    <input
                      className={field}
                      name="password"
                      type="password"
                      autoComplete="current-password"
                      required
                    />
                  </label>

                  <button
                    value="login"
                    className={button}
                  >
                    Sign in
                  </button>

                  <button
                    value="reset"
                    formNoValidate
                    className="text-cyan-200 underline"
                  >
                    Email me a password reset link
                  </button>
                </>
              )}
            </fieldset>
          </form>
        )
      )}

      <p
        role="status"
        className="mt-4 text-sm text-cyan-100"
      >
        {busy
          ? "Please wait…"
          : message}
      </p>
    </section>
  );
}
