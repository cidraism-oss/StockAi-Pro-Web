"use client";

import {
  useRef,
  useState
} from "react";

import {
  signOut,
  type Auth,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

export async function verifyPortal(
  user: User | null,
  action: string,
  code?: string
) {
  const headers:
    Record<string, string> = {
      "Content-Type":
        "application/json"
    };

  if (user) {
    headers.Authorization =
      "Bearer " +
      await user.getIdToken(true);
  }

  const check = () => {
    if (
      user &&
      clientAuth()?.currentUser?.uid !==
        user.uid
    ) {
      throw Error(
        "Account changed. Sign in again."
      );
    }
  };

  check();

  const res = await fetch(
    "/api/account/verification",

    {
      method: "POST",

      headers,

      cache: "no-store",

      credentials: "same-origin",

      redirect: "error",

      referrerPolicy: "no-referrer",

      body: JSON.stringify({
        action,
        code
      })
    }
  );

  const data = await res.json();

  check();

  if (!res.ok) {
    throw Error(
      data.message ||
      "Verification failed."
    );
  }

  return data;
}

export async function leavePortal(
  auth: Auth
) {
  try {
    await verifyPortal(
      null,
      "logout"
    );
  } finally {
    await signOut(auth);
  }
}

export default function VerificationDialog({
  user,
  done,
  cancel
}: {
  user: User;
  done: () => void;
  cancel: () => void;
}) {
  const [sent, setSent] =
    useState(false);

  const [code, enter] =
    useState("");

  const [message, say] =
    useState("");

  const [busy, lock] =
    useState(false);

  const pending = useRef(false);

  async function run(
    action: "send" | "confirm"
  ) {
    if (pending.current) return;

    pending.current = true;

    lock(true);

    say("");

    try {
      const data = await verifyPortal(
        user,

        action,

        action === "confirm"
          ? code
          : undefined
      );

      if (
        action === "send" &&
        data.sent
      ) {
        setSent(true);

        enter("");

        say(
          "Check your inbox. The code expires in 10 minutes."
        );
      } else if (
        data.verified &&
        (
          await verifyPortal(
            user,
            "status"
          )
        ).verified
      ) {
        enter("");

        done();
      } else {
        say(
          "Check that cookies are enabled and try again."
        );
      }
    } catch (e) {
      say(
        e instanceof Error
          ? e.message
          : "Please retry."
      );
    } finally {
      pending.current = false;

      lock(false);
    }
  }

  return (
    <form
      method="post"
      onSubmit={e => {
        e.preventDefault();

        void run(
          sent ? "confirm" : "send"
        );
      }}
    >
      <fieldset
        disabled={busy}
        className="space-y-4"
      >
        <legend className="font-semibold text-cyan-200">
          Verify this browser
        </legend>

        <p className="break-all">
          Use the email code sent to{" "}
          {user.email}.
          Keep this page open.
        </p>

        {sent && (
          <label className="block">
            Six-digit sign-in code

            <input
              className="mt-2 w-full rounded-xl bg-slate-900 p-3 text-white"
              required
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={code}
              onChange={e =>
                enter(e.target.value)
              }
            />
          </label>
        )}

        <button className="w-full rounded-xl bg-cyan-200 p-3 font-bold text-slate-950">
          {busy
            ? "Please wait…"
            : sent
              ? "Verify code"
              : "Email my sign-in code"}
        </button>

        {sent && (
          <button
            type="button"
            className="block text-cyan-200"
            onClick={() => run("send")}
          >
            Resend code
          </button>
        )}

        <button
          type="button"
          className="text-cyan-200 underline"
          onClick={cancel}
        >
          Sign out
        </button>

        <p role="status">
          {message}
        </p>
      </fieldset>
    </form>
  );
}
