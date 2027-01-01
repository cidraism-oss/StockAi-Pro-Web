"use client";

import Link from "next/link";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent
} from "react";

import {
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  type Auth,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "../lib/clientAuth";

import {
  useLanguage
} from "../i18n/Language";

import VerificationDialog, {
  leavePortal,
  verifyPortal
} from "./VerificationDialog";

export default function Account({
  register = false
}: {
  register?: boolean;
}) {
  const {t, lang} = useLanguage();

  const [auth, setAuth] =
    useState<Auth | null>(null);

  const [mode, setMode] =
    useState("loading");

  const [busy, lock] =
    useState(false);

  const [message, say] =
    useState("");

  const [path, setPath] =
    useState("");

  const pending = useRef(false);

  useEffect(() => {
    let active = true;

    async function init() {
      const a = clientAuth();

      if (!a) throw Error();

      await a.authStateReady();

      if (active) {
        setAuth(a);

        setMode(
          a.currentUser
            ? "check"
            : register
              ? "register"
              : "login"
        );
      }
    }

    init().catch(() => {
      if (active) {
        setMode("offline");
      }
    });

    return () => {
      active = false;
    };
  }, [register]);

  async function work(
    fn: () => Promise<void>
  ) {
    if (pending.current) return;

    pending.current = true;

    lock(true);

    say("");

    try {
      await fn();
    } catch {
      if (
        auth &&
        !auth.currentUser
      ) {
        setMode("login");
      }

      say(
        "Could not complete this step. Check your details and try again shortly."
      );
    } finally {
      pending.current = false;

      lock(false);
    }
  }

  async function check(
    user: User,
    form?: FormData
  ) {
    await user.reload();

    if (
      auth?.currentUser?.uid !== user.uid
    ) {
      throw Error();
    }

    if (!user.emailVerified) {
      setMode("check");

      say(
        "Verify your email, then return here and press Continue."
      );

      return;
    }

    const verification =
      await verifyPortal(
        user,
        "status"
      );

    if (!verification.verified) {
      setMode("verify");

      return;
    }

    const res = await fetch(
      "/api/account",

      {
        method: "POST",

        cache: "no-store",

        redirect: "error",

        headers: {
          Authorization:
            "Bearer " +
            await user.getIdToken(),

          "Content-Type":
            "application/json"
        },

        body: JSON.stringify({
          contactName:
            form?.get("contactName"),

          companyName:
            form?.get("companyName")
        })
      }
    );

    if (
      auth.currentUser?.uid !== user.uid
    ) {
      throw Error();
    }

    if (res.status === 401) {
      setMode("verify");

      return;
    }

    if (res.status === 403) {
      setMode("check");

      say(
        "Your staff access needs administrator review."
      );

      return;
    }

    if (!res.ok) throw Error();

    const data = await res.json();

    if (data.profile) {
      setMode("profile");

      return;
    }

    if (
      ![
        "/customer-portal",
        "/rep-portal",
        "/partner-portal",
        "/admin-portal"
      ].includes(data.path)
    ) {
      throw Error();
    }

    setPath(data.path);

    setMode("ready");
  }

  function logout() {
    if (auth) {
      void work(async () => {
        try {
          await leavePortal(auth);
        } finally {
          setMode("login");

          setPath("");
        }
      });
    }
  }

  function submit(
    e: FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();

    if (!auth || busy) return;

    const form = new FormData(
      e.currentTarget
    );

    const action = (
      e.nativeEvent as SubmitEvent
    ).submitter?.getAttribute("value");

    if (action === "logout") {
      return logout();
    }

    const email = String(
      form.get("email") || ""
    ).trim();

    const password = String(
      form.get("password") || ""
    );

    void work(async () => {
      auth.languageCode = lang;

      if (mode === "reset") {
        await sendPasswordResetEmail(
          auth,
          email
        ).catch(error => {
          if (
            error.code !== "auth/user-not-found"
          ) {
            throw error;
          }
        });

        say(
          "If the address is registered, check your inbox for a reset link."
        );
      } else if (
        mode === "register" ||
        action === "resend"
      ) {
        const user =
          mode === "register"
            ? (
                await createUserWithEmailAndPassword(
                  auth,
                  email,
                  password
                )
              ).user
            : auth.currentUser;

        if (!user) throw Error();

        setMode("check");

        await sendEmailVerification(user);

        say(
          "Check your inbox and spam folder. Verify your email, then press Continue."
        );
      } else {
        if (mode === "login") {
          await verifyPortal(
            null,
            "logout"
          );
        }

        const user =
          mode === "login"
            ? (
                await signInWithEmailAndPassword(
                  auth,
                  email,
                  password
                )
              ).user
            : auth.currentUser;

        if (!user) throw Error();

        setMode("check");

        await check(user, form);
      }
    });
  }

  const titles:
    Record<string, string> = {
      loading:
        "Checking account…",

      offline:
        "Accounts are currently offline",

      login:
        t("signIn"),

      register:
        "Create your account",

      reset:
        "Reset password",

      check:
        "Continue with your account",

      verify:
        "Sign-in verification",

      profile:
        "Complete your profile",

      ready:
        "Account ready"
    };

  const input =
    "mt-2 block w-full rounded-xl border border-white/20 bg-slate-950 p-3";

  const current =
    auth?.currentUser;

  return (
    <section className="glass-panel mx-auto my-12 max-w-lg space-y-6 p-7">
      <Link
        href="/"
        className="text-cyan-200"
      >
        StockAI-Pro
      </Link>

      <h1 className="text-3xl font-bold">
        {titles[mode]}
      </h1>

      {auth && (
        mode === "verify" && current ? (
          <VerificationDialog
            key={current.uid}
            user={current}
            cancel={logout}
            done={() =>
              void work(async () => {
                setMode("check");

                await check(current);
              })
            }
          />
        ) : (
          <form
            key={mode}
            method="post"
            onSubmit={submit}
          >
            <fieldset
              disabled={busy}
              className="flex flex-col gap-5"
            >
              {[
                "login",
                "register",
                "reset"
              ].includes(mode) && (
                <label>
                  Email

                  <input
                    className={input}
                    type="email"
                    name="email"
                    autoComplete="email"
                    required
                  />
                </label>
              )}

              {(
                mode === "login" ||
                mode === "register"
              ) && (
                <label>
                  Password{" "}

                  {mode === "register" &&
                    "(12 characters minimum)"}

                  <input
                    className={input}
                    type="password"
                    name="password"
                    required
                    minLength={
                      mode === "register"
                        ? 12
                        : 1
                    }
                    autoComplete={
                      mode === "register"
                        ? "new-password"
                        : "current-password"
                    }
                  />
                </label>
              )}

              {mode === "profile" && (
                <>
                  <label>
                    Full name

                    <input
                      className={input}
                      name="contactName"
                      maxLength={100}
                      required
                    />
                  </label>

                  <label>
                    Company (optional)

                    <input
                      className={input}
                      name="companyName"
                      maxLength={150}
                    />
                  </label>
                </>
              )}

              {current && (
                <p className="break-all">
                  {current.email}
                </p>
              )}

              {mode === "ready" ? (
                <Link
                  href={path}
                  className="text-cyan-200"
                >
                  Open portal →
                </Link>
              ) : (
                <button className="rounded-xl bg-cyan-200 p-3 font-bold text-slate-950">
                  {busy
                    ? "Please wait…"
                    : mode === "reset"
                      ? "Send reset email"
                      : "Continue"}
                </button>
              )}

              {mode === "check" &&
                !current?.emailVerified && (
                  <button value="resend">
                    Resend verification email
                  </button>
                )}

              {current && (
                <button
                  value="logout"
                  formNoValidate
                >
                  Sign out
                </button>
              )}

              {!current &&
                [
                  "login",
                  "register",
                  "reset"
                ].map(
                  m =>
                    m !== mode && (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          say("");
                          setMode(m);
                        }}
                      >
                        {titles[m]}
                      </button>
                    )
                )}
            </fieldset>
          </form>
        )
      )}

      <p role="status">
        {message}
      </p>

      <Link
        href="/solutions"
        className="text-cyan-200"
      >
        {t("solutions")} →
      </Link>
    </section>
  );
}
