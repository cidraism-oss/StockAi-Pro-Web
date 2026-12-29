"use client";

import {
  useEffect,
  useState,
  type FormEvent
} from "react";

import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

const field = `
  mt-2
  w-full
  rounded-xl
  border
  border-white/20
  bg-black/40
  p-3
`;

const button = `
  w-full
  rounded-xl
  bg-cyan-300
  p-3
  font-semibold
  text-slate-950
  disabled:opacity-50
`;

export default function WebsiteSetup() {
  const [id, setId] = useState("");

  const [user, setUser] =
    useState<User | null>(null);

  const [busy, setBusy] =
    useState(true);

  const [message, setMessage] =
    useState(
      "Checking your invitation link…"
    );

  useEffect(() => {
    const key =
      new URLSearchParams(
        window.location.search
      ).get("invite") || "";

    if (!/^[a-f0-9]{64}$/.test(key)) {
      setMessage(
        "Open the complete invitation link in your purchase email."
      );

      return;
    }

    const auth = clientAuth();

    if (!auth) {
      setMessage(
        "Sign-in is unavailable. Please try again later."
      );

      return;
    }

    return onAuthStateChanged(
      auth,
      current => {
        setId(key);
        setUser(current);
        setMessage("");
        setBusy(false);
      }
    );
  }, []);

  async function submit(
    event: FormEvent<HTMLFormElement>
  ) {
    event.preventDefault();

    const auth = clientAuth();

    if (!auth || busy || !id) {
      return;
    }

    const data = new FormData(
      event.currentTarget
    );

    const action = (
      event.nativeEvent as SubmitEvent
    ).submitter?.getAttribute("value");

    setBusy(true);
    setMessage("");

    try {
      if (!user) {
        const email = String(
          data.get("email") || ""
        ).trim();

        if (action === "reset") {
          if (!email) {
            return setMessage(
              "Enter your purchase email first."
            );
          }

          await sendPasswordResetEmail(
            auth,
            email
          );

          setMessage(
            "Check your inbox, set your password and return here to sign in."
          );
        } else {
          await signInWithEmailAndPassword(
            auth,
            email,
            String(
              data.get("password") || ""
            )
          );
        }

        return;
      }

      if (action === "switch") {
        await signOut(auth);

        return;
      }

      const token =
        await user.getIdToken(true);

      const res = await fetch(
        "/api/portal/website-invitation",
        {
          method: "POST",

          headers: {
            Authorization:
              "Bearer " + token,

            "Content-Type":
              "application/json"
          },

          body: JSON.stringify({
            id,
            confirm: true
          }),

          referrerPolicy: "no-referrer"
        }
      );

      const result = await res.json();

      if (
        !res.ok ||
        result.accepted !== true
      ) {
        setMessage(
          result.error ||
            "Please try again."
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
      setMessage(
        user
          ? "Please sign in again and retry."
          : "Check your email and password or try again later."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="
        mx-auto
        my-16
        max-w-md
        rounded-3xl
        border
        border-cyan-300/20
        bg-slate-950/85
        p-7
        text-white
        shadow-xl
        backdrop-blur
      "
    >
      <p
        className="
          text-sm
          font-semibold
          tracking-widest
          text-cyan-300
        "
      >
        STOCKAI-PRO
      </p>

      <h1
        className="
          mt-3
          text-3xl
          font-bold
        "
      >
        Set up your portal
      </h1>

      {id && (
        <form
          onSubmit={submit}
          className="mt-6"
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
                  type="submit"
                  value="accept"
                  className={button}
                >
                  Finish setup and open dashboard
                </button>

                <button
                  type="submit"
                  value="switch"
                  className="
                    text-cyan-200
                    underline
                  "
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
                  type="submit"
                  value="login"
                  className={button}
                >
                  Sign in
                </button>

                <button
                  type="submit"
                  value="reset"
                  formNoValidate
                  className="
                    text-cyan-200
                    underline
                  "
                >
                  Email me a password reset link
                </button>
              </>
            )}
          </fieldset>
        </form>
      )}

      <p
        role="status"
        className="
          mt-4
          text-sm
          text-cyan-100
        "
      >
        {message || (
          busy ? "Please wait…" : ""
        )}
      </p>
    </section>
  );
}
