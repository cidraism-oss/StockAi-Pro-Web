import "server-only";

export const widgetPath =
  "src/components/Assistant.tsx";

export const widget = String.raw`"use client";

import { useEffect, useRef, useState } from "react";
import * as copy from "../lib/translations";

type Page = {
  title: string;
  path: string;
};

type Mic = {
  lang: string;

  start(): void;

  abort(): void;

  onresult: (e: {
    results: ArrayLike<
      ArrayLike<{
        transcript: string;
      }>
    >;
  }) => void;

  onerror: () => void;

  onend: () => void;
};

type Device = Window & {
  SpeechRecognition?: new () => Mic;

  webkitSpeechRecognition?: new () => Mic;
};

const defaults = {
  open: "Ask CORE",

  close: "Close",

  find: "Find a page",

  listen: "Speak",

  stop: "Stop",

  read: "Read aloud",

  private: "Open private CORE",

  hint:
    "Say a page title to find it. Choose a result to open it.",

  consent:
    "Allow voice input. Your browser may send audio to its speech service.",

  error:
    "Please try again or type a page title.",

  list: "Available pages",

  matches: "Matching pages",

  waiting: "Searching…"
};

type Labels = typeof defaults;

const dictionary = (
  copy as unknown as {
    assistantLabels?: Record<
      string,
      Partial<Labels>
    >;
  }
).assistantLabels;

function safe(p: Page) {
  return (
    typeof p?.title === "string" &&

    typeof p.path === "string" &&

    /^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/.test(
      p.path
    ) &&

    !/^\/api(\/|$)/.test(p.path)
  );
}

export function Assistant() {
  const [open, show] =
    useState(false);

  const [lang, language] =
    useState("en");

  const [allow, consent] =
    useState(false);

  const [active, listening] =
    useState(false);

  const [busy, working] =
    useState(false);

  const [text, edit] =
    useState("");

  const [pages, results] =
    useState<Page[]>([]);

  const [status, say] =
    useState("");

  const [linked, connect] =
    useState(false);

  const mic =
    useRef<Mic | null>(null);

  const task =
    useRef<AbortController | null>(
      null
    );

  const t = {
    ...defaults,

    ...(
      dictionary?.[lang] ??
      dictionary?.[lang.split("-")[0]]
    )
  };

  function cancel() {
    const current = mic.current;

    mic.current = null;

    current?.abort();

    window.speechSynthesis?.cancel();

    task.current?.abort();

    task.current = null;
  }

  useEffect(() => {
    const root =
      document.documentElement;

    const sync = () =>
      language(
        root.lang ||
        navigator.language ||
        "en"
      );

    sync();

    const observer =
      new MutationObserver(sync);

    observer.observe(root, {
      attributes: true,

      attributeFilter: ["lang"]
    });

    return () => {
      observer.disconnect();

      cancel();
    };
  }, []);

  async function find(
    message: string
  ) {
    if (
      !message.trim() ||
      message.length > 1000
    ) {
      return;
    }

    task.current?.abort();

    const controller =
      new AbortController();

    task.current = controller;

    const timer = setTimeout(
      () => controller.abort(),
      8000
    );

    working(true);

    results([]);

    connect(false);

    say(t.waiting);

    try {
      const res = await fetch(
        "/api/assistant",
        {
          method: "POST",

          credentials: "omit",

          redirect: "error",

          headers: {
            "Content-Type":
              "application/json"
          },

          body: JSON.stringify({
            message
          }),

          signal:
            controller.signal
        }
      );

      if (!res.ok) {
        throw Error();
      }

      const data = await res.json();

      if (
        task.current !== controller
      ) {
        return;
      }

      if (
        !Array.isArray(data.links) ||

        data.links.length > 100 ||

        !data.links.every(safe)
      ) {
        throw Error();
      }

      results(data.links);

      connect(
        data.connected === true
      );

      say(
        data.kind === "matches"
          ? t.matches
          : t.list
      );
    } catch {
      if (
        task.current === controller
      ) {
        say(t.error);
      }
    } finally {
      clearTimeout(timer);

      if (
        task.current === controller
      ) {
        task.current = null;

        working(false);
      }
    }
  }

  function speak() {
    const device =
      window as Device;

    const Recognition =
      device.SpeechRecognition ??
      device.webkitSpeechRecognition;

    if (!Recognition || !allow) {
      return say(t.error);
    }

    try {
      window.speechSynthesis?.cancel();

      const input =
        new Recognition();

      mic.current = input;

      input.lang = lang;

      input.onresult = e => {
        if (
          mic.current !== input
        ) {
          return;
        }

        const value =
          e.results[0]?.[0]
            ?.transcript?.trim();

        if (
          !value ||
          value.length > 1000
        ) {
          return say(t.error);
        }

        edit(value);

        void find(value);
      };

      input.onerror = () => {
        if (
          mic.current === input
        ) {
          say(t.error);
        }
      };

      input.onend = () => {
        if (
          mic.current === input
        ) {
          mic.current = null;

          listening(false);
        }
      };

      listening(true);

      input.start();
    } catch {
      mic.current = null;

      listening(false);

      say(t.error);
    }
  }

  function read() {
    if (!window.speechSynthesis) {
      return say(t.error);
    }

    window.speechSynthesis.cancel();

    const speech =
      new SpeechSynthesisUtterance(
        [
          status,

          ...pages.map(
            p => p.title
          )
        ]
          .join(". ")
          .slice(0, 1500)
      );

    speech.lang = lang;

    window.speechSynthesis.speak(
      speech
    );
  }

  return (
    <aside
      aria-label="CORE"
      style={{
        position: "fixed",

        right: 16,

        bottom: 16,

        zIndex: 9999,

        maxWidth:
          "calc(100vw - 32px)",

        font: "16px system-ui"
      }}
    >
      {open && (
        <section
          style={{
            background: "#071527",

            color: "#e9fcff",

            padding: 18,

            borderRadius: 18,

            border:
              "1px solid #28718c",

            maxHeight: "65vh",

            overflow: "auto",

            width: 320,

            maxWidth: "100%",

            boxSizing: "border-box"
          }}
        >
          <strong>CORE</strong>

          <p>{t.hint}</p>

          <form
            onSubmit={e => {
              e.preventDefault();

              void find(text);
            }}
          >
            <input
              aria-label={t.find}

              value={text}

              maxLength={1000}

              disabled={active || busy}

              style={{
                width: "95%",

                background: "white",

                color: "#071527",

                padding: 6
              }}

              onChange={e =>
                edit(e.target.value)
              }
            />

            <button
              disabled={
                busy ||
                active ||
                !text.trim()
              }
            >
              {t.find}
            </button>
          </form>

          <label
            style={{
              display: "block",

              margin: "12px 0"
            }}
          >
            <input
              type="checkbox"

              checked={allow}

              onChange={e => {
                consent(
                  e.target.checked
                );

                if (!e.target.checked) {
                  cancel();

                  listening(false);

                  working(false);
                }
              }}
            />

            {" "}

            {t.consent}
          </label>

          <button
            disabled={
              !allow ||
              busy ||
              active
            }

            onClick={speak}
          >
            {t.listen}
          </button>

          <button
            disabled={
              !pages.length ||
              active
            }

            onClick={read}
          >
            {t.read}
          </button>

          <button
            onClick={() => {
              cancel();

              listening(false);

              working(false);

              if (busy) {
                say("");
              }
            }}
          >
            {t.stop}
          </button>

          <p role="status">
            {status}
          </p>

          {pages.map(p => (
            <a
              key={p.path}

              style={{
                display: "block",

                color: "#89edff",

                padding: "6px 0"
              }}

              href={p.path}
            >
              {p.title}
            </a>
          ))}

          {linked && (
            <a
              href="/api/assistant?workspace=1"

              target="_blank"

              rel="noopener noreferrer"

              style={{
                color: "white"
              }}
            >
              {t.private}
            </a>
          )}
        </section>
      )}

      <button
        aria-expanded={open}

        style={{
          background: "#77ecff",

          color: "#071527",

          borderRadius: 24,

          padding: "12px 20px",

          cursor: "pointer"
        }}

        onClick={() => {
          if (open) {
            cancel();

            listening(false);

            working(false);

            consent(false);

            say("");
          }

          show(!open);
        }}
      >
        {open ? t.close : t.open}
      </button>
    </aside>
  );
}

export default Assistant;
`;
