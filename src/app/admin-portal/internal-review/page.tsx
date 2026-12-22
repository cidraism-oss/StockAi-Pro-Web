"use client";

import Link from "next/link";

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

type Review = {
  name: string;

  revision: number;

  token: string;

  sequence: number;

  approved: boolean;

  css: string;

  pages: {
    title: string;
    path: string;
    body: string;
  }[];
};

const button =
  "rounded border border-cyan-400 px-4 py-2 disabled:opacity-50";

function markup(
  r: Review,
  index: number
) {
  const escape = (s: string) =>
    s.replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");

  const p = r.pages[index];

  return (
    '<!doctype html>' +

    '<html lang="en">' +

    '<head>' +

    '<meta charset="utf-8">' +

    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">' +

    '<style>' +

    r.css +

    '</style>' +

    '</head>' +

    '<body>' +

    '<header>' +

    '<strong>' +

    escape(r.name) +

    '</strong>' +

    '<nav>' +

    r.pages.map(
      v =>
        "<a>" +
        escape(v.title) +
        "</a>"
    ).join("") +

    '</nav>' +

    '</header>' +

    '<main>' +

    '<h1>' +

    escape(
      p.path === "/"
        ? r.name
        : p.title
    ) +

    '</h1>' +

    '<p>' +

    escape(p.body) +

    '</p>' +

    '</main>' +

    '</body>' +

    '</html>'
  );
}

function Panel({
  user
}: {
  user: User;
}) {
  const [id, edit] =
    useState("");

  const [review, show] =
    useState<Review | null>(null);

  const [index, select] =
    useState(0);

  const [mobile, narrow] =
    useState(false);

  const [busy, lock] =
    useState(false);

  const [notice, say] =
    useState("");

  async function run(
    action:
      | "load"
      | "approve"
      | "withdraw"
  ) {
    if (
      !id ||
      busy
    ) {
      return;
    }

    if (
      action !== "load" &&

      !window.confirm(
        (
          action === "approve"
            ? "Approve "
            : "Withdraw approval for "
        ) +

        review?.name +

        " revision " +

        review?.revision +

        "? The product stays unpublished."
      )
    ) {
      return;
    }

    lock(true);

    say("");

    try {
      const res = await fetch(
        "/api/admin/internal-review",

        {
          method: "POST",

          cache: "no-store",

          headers: {
            Authorization:
              "Bearer " +
              await user.getIdToken(),

            "Content-Type":
              "application/json"
          },

          body: JSON.stringify({
            id,

            action,

            token:
              review?.token,

            sequence:
              review?.sequence,

            confirmed:
              action !== "load"
          })
        }
      );

      const result = await res.json();

      if (!res.ok) {
        show(null);

        return say(
          res.status === 403
            ? "Owner access required."

            : result.error ||

              "Review unavailable. Reload the verified product."
        );
      }

      select(0);

      show(result);

      say(
        result.approved
          ? "Approved for release review. Still unpublished."

          : "No active approval."
      );

    } catch {
      show(null);

      say(
        "Request could not be confirmed. Reload before retrying."
      );

    } finally {
      lock(false);
    }
  }

  return (
    <fieldset
      disabled={busy}

      className="min-w-0 space-y-4"
    >
      <label className="block">
        Catalogue product ID

        <input
          className="block w-full rounded bg-slate-900 p-3"

          maxLength={64}

          value={id}

          onChange={e => {
            edit(
              e.target.value.trim()
            );

            show(null);

            say("");
          }}
        />
      </label>

      <button
        className={button}

        disabled={!id}

        onClick={() => run("load")}
      >
        Load verified revision
      </button>

      <p role="status">
        {busy
          ? "Checking revision…"
          : notice}
      </p>

      {review && (
        <>
          <h2 className="text-xl">
            {review.name}

            {" "}· Revision{" "}

            {review.revision}
          </h2>

          <p>
            Static preview of the saved page
            text and styling.

            {" "}Use the selector to change
            pages.

            {" "}Voice, forms and the assistant
            do not run here.
          </p>

          <div className="flex flex-wrap gap-3">
            <select
              className="max-w-full rounded bg-slate-900 p-2"

              aria-label="Preview page"

              value={index}

              onChange={e =>
                select(
                  Number(e.target.value)
                )
              }
            >
              {review.pages.map(
                (p, i) => (
                  <option
                    value={i}

                    key={p.path}
                  >
                    {p.path}
                  </option>
                )
              )}
            </select>

            <button
              className={button}

              onClick={() =>
                narrow(!mobile)
              }
            >
              {mobile
                ? "Full width"
                : "Phone width"}
            </button>
          </div>

          <iframe
            sandbox=""

            title="Internal Website preview"

            referrerPolicy="no-referrer"

            className="mx-auto block h-[65vh] w-full rounded border border-cyan-700"

            style={{
              maxWidth:
                mobile
                  ? 390
                  : "100%"
            }}

            srcDoc={
              markup(
                review,
                index
              )
            }
          />

          <button
            className={button}

            onClick={() =>
              run(
                review.approved
                  ? "withdraw"
                  : "approve"
              )
            }
          >
            {review.approved
              ? "Withdraw approval"
              : "Approve this revision"}
          </button>
        </>
      )}
    </fieldset>
  );
}

export default function Page() {
  const [user, set] =
    useState<User | null>();

  useEffect(() => {
    const auth = clientAuth();

    if (!auth) {
      set(null);
      return;
    }

    return onAuthStateChanged(
      auth,

      set,

      () => set(null)
    );
  }, []);

  return (
    <main className="mx-auto max-w-6xl space-y-5 p-6 text-white">
      <h1 className="text-3xl">
        Internal Website review
      </h1>

      <Link
        className="text-cyan-200 underline"

        href="/admin-portal/products"
      >
        Return to products
      </Link>

      {user === undefined
        ? "Checking sign-in…"

        : user
          ? (
              <Panel
                key={user.uid}

                user={user}
              />
            )

          : "Sign in with your owner account."}
    </main>
  );
}
