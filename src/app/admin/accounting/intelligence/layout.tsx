"use client";

import {
  useEffect,
  useRef,
  useState
} from "react";

import {
  onAuthStateChanged,
  type User
} from "firebase/auth";

import {
  clientAuth
} from "../../../../lib/clientAuth";

import {
  classify,
  explain,
  topics,
  type Topic,
  type Snapshot
} from "../../../../lib/financeAssistant";

type Mic = {
  lang: string;

  start(): void;

  abort(): void;

  onresult: (
    e: {
      results: {
        transcript: string;
      }[][];
    }
  ) => void;

  onerror: () => void;

  onend: () => void;
};

type Browser = Window & {
  SpeechRecognition?: new () => Mic;

  webkitSpeechRecognition?: new () => Mic;
};

type Turn = {
  question: string;
  answer: string;
  topic: Topic;
};

export default function Layout({
  children
}: {
  children: React.ReactNode;
}) {
  const [user, set] =
    useState<User | null>(null);

  useEffect(() => {
    const auth = clientAuth();

    if (auth) {
      return onAuthStateChanged(
        auth,
        set
      );
    }
  }, []);

  return (
    <>
      {user && (
        <Assistant
          key={user.uid}
          user={user}
        />
      )}

      {children}
    </>
  );
}

function Assistant({
  user
}: {
  user: User;
}) {
  const [month, setMonth] = useState(
    new Date(
      Date.now() + 7200000
    )
      .toISOString()
      .slice(0, 7)
  );

  const [start, setStart] =
    useState("");

  const [question, ask] =
    useState("");

  const [ai, enable] =
    useState(false);

  const [busy, wait] =
    useState(false);

  const [listening, listen] =
    useState(false);

  const [error, tell] =
    useState("");

  const [turns, setTurns] =
    useState<Turn[]>([]);

  const mic = useRef<Mic | null>(
    null
  );

  useEffect(
    () => () => {
      mic.current?.abort();

      window.speechSynthesis?.cancel();
    },
    []
  );

  function clear() {
    setTurns([]);

    tell("");

    ask("");

    window.speechSynthesis?.cancel();

    mic.current?.abort();
  }

  function dictate() {
    if (mic.current) {
      mic.current.abort();

      return;
    }

    const w = window as Browser;

    const Recognition =
      w.SpeechRecognition ??
      w.webkitSpeechRecognition;

    if (!Recognition) {
      return tell(
        "Microphone recognition unavailable. Type your question."
      );
    }

    try {
      window.speechSynthesis?.cancel();

      const m = new Recognition();

      mic.current = m;

      m.lang = "en-ZA";

      m.onresult = e =>
        ask(
          e.results[0][0]
            .transcript
            .slice(0, 300)
        );

      m.onerror = () =>
        tell(
          "Dictation stopped. Type or retry."
        );

      m.onend = () => {
        mic.current = null;

        listen(false);
      };

      tell("");

      listen(true);

      m.start();
    } catch {
      mic.current = null;

      listen(false);

      tell("Microphone unavailable");
    }
  }

  function speak(text: string) {
    if (!window.speechSynthesis) {
      return tell(
        "Speech unavailable"
      );
    }

    window.speechSynthesis.cancel();

    const voice =
      new SpeechSynthesisUtterance(
        text
      );

    voice.lang = "en-ZA";

    window.speechSynthesis.speak(
      voice
    );
  }

  async function run(
    choice?: Topic
  ) {
    const q =
      choice ?? question.trim();

    if (
      !month ||
      !start ||
      !q
    ) {
      return tell(
        "Select both months and enter a question."
      );
    }

    wait(true);

    tell("");

    window.speechSynthesis?.cancel();

    try {
      const headers = {
        Authorization:
          "Bearer " +
          await user.getIdToken(),

        "Content-Type":
          "application/json"
      };

      let topic =
        choice ?? classify(q);

      if (!choice && ai) {
        const res = await fetch(
          "/api/admin/accounting/interpret",
          {
            method: "POST",

            headers,

            body: JSON.stringify({
              question: q
            })
          }
        );

        const data = await res.json();

        if (!res.ok) {
          throw Error(data.error);
        }

        topic = data.topic;
      }

      if (
        !topics.includes(topic) ||
        topic === "unknown"
      ) {
        throw Error(
          "Unsupported question. Choose a report button below."
        );
      }

      const params =
        new URLSearchParams({
          month,
          start
        });

      const res = await fetch(
        "/api/admin/accounting/reports?" +
          params,
        {
          headers,

          cache: "no-store"
        }
      );

      const r = await res.json();

      if (!res.ok) {
        throw Error(r.error);
      }

      if (r.month !== month) {
        throw Error(
          "Check the report month"
        );
      }

      const answer = explain(
        r as Snapshot,
        topic
      );

      setTurns(old =>
        [
          {
            question: q,
            answer,
            topic
          },
          ...old
        ].slice(0, 6)
      );

      ask("");
    } catch (e) {
      tell(
        e instanceof Error
          ? e.message
          : "Please retry"
      );
    } finally {
      wait(false);
    }
  }

  const box =
    "block w-full rounded bg-slate-800 p-2";

  return (
    <section
      className="
        mx-auto
        my-5
        max-w-5xl
        space-y-4
        rounded-xl
        border
        border-cyan-900
        bg-slate-950
        p-6
        text-white
        print:hidden
      "
    >
      <h2 className="text-2xl text-cyan-200">
        CORE · Financial assistant
      </h2>

      <p>
        Uses the selected period and posted
        journal only. Each answer refreshes
        the report.
      </p>

      <fieldset
        disabled={busy || listening}
        className="space-y-4"
      >
        <div
          className="
            grid
            gap-4
            sm:grid-cols-2
          "
        >
          <label>
            Report month

            <input
              type="month"
              className={box}
              value={month}
              onChange={e => {
                clear();

                setMonth(e.target.value);
              }}
            />
          </label>

          <label>
            Financial year starts

            <select
              className={box}
              value={start}
              onChange={e => {
                clear();

                setStart(e.target.value);
              }}
            >
              <option value="">
                Choose month
              </option>

              {Array.from(
                {
                  length: 12
                },
                (_, i) => (
                  <option
                    key={i}
                    value={i + 1}
                  >
                    {new Date(
                      2026,
                      i,
                      1
                    ).toLocaleString(
                      "en-ZA",
                      {
                        month: "long"
                      }
                    )}
                  </option>
                )
              )}
            </select>
          </label>
        </div>

        <label className="block">
          <input
            type="checkbox"
            checked={ai}
            onChange={e =>
              enable(e.target.checked)
            }
          />

          {" "}Send question text to OpenAI
          for interpretation. Optional, may
          cost money. Omit personal details.
        </label>

        <form
          className="flex gap-3"
          onSubmit={e => {
            e.preventDefault();

            void run();
          }}
        >
          <input
            className={box}
            maxLength={300}
            value={question}
            aria-label="Financial question"
            placeholder="What was my largest expense?"
            onChange={e =>
              ask(e.target.value)
            }
          />

          <button>
            {busy
              ? "Checking…"
              : "Ask"}
          </button>
        </form>

        <div
          className="
            flex
            flex-wrap
            gap-4
            text-cyan-200
          "
        >
          {topics
            .filter(
              t => t !== "unknown"
            )
            .map(t => (
              <button
                key={t}
                onClick={() =>
                  void run(t)
                }
              >
                {t}
              </button>
            ))}
        </div>
      </fieldset>

      <p>
        Your browser may process speech online.
        Check dictated text before pressing Ask.
      </p>

      <div
        className="
          flex
          flex-wrap
          gap-5
        "
      >
        <button
          disabled={busy}
          onClick={dictate}
        >
          {listening
            ? "Cancel"
            : "Dictate question"}
        </button>

        <button
          onClick={() =>
            window.speechSynthesis?.cancel()
          }
        >
          Stop voice
        </button>

        <button
          disabled={busy || listening}
          onClick={clear}
        >
          Clear session
        </button>
      </div>

      {error && (
        <p
          role="alert"
          className="text-amber-200"
        >
          {error}
        </p>
      )}

      {turns.map((t, i) => (
        <article
          key={i}
          className="
            space-y-2
            border-t
            border-slate-700
            pt-3
          "
        >
          <p>
            {t.question}
            {" · "}
            {t.topic}
          </p>

          <p>
            {t.answer}
          </p>

          <button
            disabled={listening}
            className="text-cyan-200"
            onClick={() =>
              speak(t.answer)
            }
          >
            Read aloud
          </button>
        </article>
      ))}
    </section>
  );
}
