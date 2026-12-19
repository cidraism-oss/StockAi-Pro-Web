"use client";

import {
  useEffect,
  useState
} from "react";

import {
  useParams
} from "next/navigation";

import Link from "next/link";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "@/lib/clientAuth";

import CoreVoice from "@/components/CoreVoice";

type Result = {
  mode: string;

  version: number;

  next: number;

  checked: number;

  pages: {
    title: string;
    path: string;
  }[];

  matches: {
    seq: number;
    kind: string;
    excerpt: string;
  }[];
};

type Quote = {
  available: boolean;

  maximum: number;

  version: number;

  markup: number;
};

const button =
  "rounded-xl bg-cyan-300 px-4 py-2 text-slate-950 disabled:opacity-40";

const panel =
  "space-y-3 rounded-xl border border-cyan-900 bg-slate-950/90 p-5";

function Assistant({
  user,
  product
}: {
  user: User;
  product: string;
}) {
  const [text, setText] =
    useState("");

  const [memory, setMemory] =
    useState(false);

  const [result, setResult] =
    useState<Result>();

  const [quote, setQuote] =
    useState<Quote>();

  const [balance, setBalance] =
    useState<number>();

  const [accepted, setAccepted] =
    useState(false);

  const [busy, setBusy] =
    useState(false);

  const [listening, setListening] =
    useState(false);

  const [notice, setNotice] =
    useState("");

  const [reply, setReply] =
    useState("");

  const [key, setKey] =
    useState("");

  const [selected, setSelected] =
    useState<string[]>([]);

  const draft = [
    text.trim(),
    ...selected
  ].join("\n\n");

  const locked = busy || listening;

  async function request(
    url: string,
    body?: object
  ) {
    const res = await fetch(
      "/api/" + url,
      {
        method: body ? "POST" : "GET",

        cache: "no-store",

        headers: {
          Authorization:
            "Bearer " +
            await user.getIdToken(),

          "Content-Type":
            "application/json"
        },

        body: body
          ? JSON.stringify(body)
          : undefined
      }
    );

    const data = await res.json();

    if (!res.ok) {
      throw Error(
        data.error ||
          "Request unavailable."
      );
    }

    return data;
  }

  function edit(value: string) {
    setText(value);

    setSelected([]);

    setKey("");

    setResult(undefined);

    setQuote(undefined);

    setAccepted(false);

    setNotice("");

    setReply("");
  }

  async function search(
    before = 0
  ) {
    setBusy(true);

    setAccepted(false);

    setQuote(undefined);

    setResult(undefined);

    setBalance(undefined);

    setSelected([]);

    setReply("");

    setNotice("");

    try {
      const found: Result =
        await request(
          "connected/search",
          {
            product,

            memory,

            text,

            before,

            version: before
              ? result?.version
              : undefined
          }
        );

      setResult(found);

      setReply(
        [
          ...found.pages.map(
            p => p.title + " " + p.path
          ),

          ...found.matches.map(
            m => m.excerpt
          )
        ].join("\n\n") ||
          "No matches in this search."
      );

      setNotice(
        "Free search complete. No AI credits used."
      );

      if (found.mode === "live") {
        const [
          rate,
          wallet
        ] = await Promise.all([
          request(
            "portal/ai-pricing"
          ).catch(() => null),

          request(
            "portal/credits"
          ).catch(() => null)
        ]);

        if (
          wallet?.mode === "live" &&
          !wallet.legacy
        ) {
          setBalance(wallet.available);
        }

        if (rate?.available) {
          setQuote(rate);
        }
      }
    } catch (e) {
      setNotice(
        e instanceof Error
          ? e.message
          : "Search unavailable."
      );
    } finally {
      setBusy(false);
    }
  }

  async function ask() {
    if (
      !accepted ||

      !quote ||

      !result ||

      locked ||

      draft.length > 800
    ) {
      return;
    }

    setBusy(true);

    setAccepted(false);

    try {
      const id =
        key || crypto.randomUUID();

      setKey(id);

      const answer = await request(
        "portal/assistant",
        {
          action: "ask",

          product,

          connection: result.version,

          text: draft,

          key: id,

          confirm: true,

          version: quote.version,

          accept: quote.maximum
        }
      );

      edit("");

      setReply(answer.reply);

      setNotice(
        answer.charge +
          " credits charged. Exchange saved in project memory."
      );
    } catch (e) {
      setNotice(
        e instanceof Error
          ? e.message
          : "Retry the same draft to check the result."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-5">
      <p>
        Search this product first.
        Paid answers require your
        approval each time.
      </p>

      {!busy && (
        <CoreVoice
          draft={draft}
          reply={reply}
          listening={listening}
          setListening={setListening}
          append={words =>
            edit(
              (
                text +
                " " +
                words
              ).trim()
            )
          }
        />
      )}

      <textarea
        className={panel + " w-full"}
        rows={4}
        aria-label="Question"
        placeholder="What would you like to find?"
        value={text}
        disabled={locked}
        onChange={e =>
          edit(e.target.value)
        }
      />

      <label className="block">
        <input
          type="checkbox"
          disabled={locked}
          checked={memory}
          onChange={e => {
            setMemory(e.target.checked);

            edit(text);
          }}
        />

        {" "}

        Include private project notes
        in this search
      </label>

      <button
        className={button}
        disabled={
          locked ||
          !text.trim() ||
          text.length > 800
        }
        onClick={() => search()}
      >
        Search free · {text.length}/800
      </button>

      <p role="status">
        {busy
          ? "Working…"
          : notice}
      </p>

      {reply && !result && (
        <p
          className={
            panel +
            " whitespace-pre-wrap break-words"
          }
        >
          {reply}
        </p>
      )}

      {result && (
        <div className={panel}>
          <h2>
            Product pages · {result.mode}
          </h2>

          {result.pages.map(p => (
            <p key={p.path}>
              {p.title} · {p.path}
            </p>
          ))}

          {!result.pages.length && (
            <p>
              No matching page titles.
            </p>
          )}

          {memory && (
            <p>
              {result.checked} notes
              checked in this group ·
              {" "}
              {result.matches.length}
              {" "}
              matches
            </p>
          )}

          {result.matches.map(m => (
            <label
              className="block break-words"
              key={m.seq}
            >
              <input
                type="checkbox"
                disabled={
                  locked || !quote
                }
                checked={
                  selected.includes(
                    m.excerpt
                  )
                }
                onChange={e => {
                  setSelected(
                    e.target.checked
                      ? [
                          ...selected,
                          m.excerpt
                        ]
                      : selected.filter(
                          s =>
                            s !== m.excerpt
                        )
                  );

                  setAccepted(false);

                  setKey("");
                }}
              />

              {" "}

              Include #{m.seq} · {m.kind}
              {" "}—{" "}
              {m.excerpt}
            </label>
          ))}

          {!!result.next && (
            <button
              className="underline"
              disabled={locked}
              onClick={() =>
                search(result.next)
              }
            >
              Search older notes and
              clear selections
            </button>
          )}

          {quote ? (
            <>
              <h2>
                Review your draft ·
                {" "}
                {draft.length}/800
              </h2>

              <p className="whitespace-pre-wrap break-words">
                {draft}
              </p>

              <p>
                {balance === undefined
                  ? "Balance unavailable"
                  : balance +
                    " credits available"}
              </p>

              <label className="block">
                <input
                  type="checkbox"
                  checked={accepted}
                  disabled={locked}
                  onChange={e =>
                    setAccepted(
                      e.target.checked
                    )
                  }
                />

                {" "}

                Send this draft to OpenAI
                and save the exchange in
                project memory.

                {" "}

                I accept up to
                {" "}
                {quote.maximum}
                {" "}
                credits
                {" "}
                (R
                {(
                  quote.maximum / 100
                ).toFixed(2)}
                ), including
                {" "}
                {quote.markup}% markup.
              </label>

              <button
                className={button}
                disabled={
                  locked ||
                  !accepted ||
                  draft.length > 800
                }
                onClick={ask}
              >
                {key
                  ? "Retry same request"
                  : "Ask CORE"}
              </button>
            </>
          ) : (
            <p>
              Paid answers unavailable.
            </p>
          )}
        </div>
      )}

      <Link
        className="block underline"
        href="/project-memory"
      >
        View saved project history
      </Link>
    </section>
  );
}

export default function Connected() {
  const {
    product
  } = useParams<{
    product: string;
  }>();

  const [user, setUser] =
    useState<User | null>();

  useEffect(() => {
    if (window.self !== window.top) {
      setUser(null);

      return;
    }

    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,
        setUser
      );
    }

    setUser(null);
  }, []);

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-6 py-16 text-white">
      <Link
        className="text-cyan-200"
        href="/customer-portal"
      >
        ← Customer portal
      </Link>

      <h1 className="text-3xl font-semibold">
        CORE · Product assistant
      </h1>

      {user ? (
        <Assistant
          key={
            user.uid +
            ":" +
            product
          }
          user={user}
          product={product}
        />
      ) : (
        <p>
          {user === undefined
            ? "Checking account…"
            : "Open this page directly and sign in through the customer portal."}
        </p>
      )}
    </main>
  );
}
