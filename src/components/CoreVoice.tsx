"use client";

import {
  useEffect,
  useRef,
  useState
} from "react";

type Mic = {
  lang: string;

  start(): void;

  abort(): void;

  onresult: (e: {
    results: ArrayLike<{
      isFinal: boolean;
      0: {
        transcript: string;
      };
    }>;
  }) => void;

  onerror: () => void;

  onend: () => void;
};

type Constructor = new () => Mic;

function recognition() {
  const w = window as Window & {
    SpeechRecognition?: Constructor;
    webkitSpeechRecognition?: Constructor;
  };

  return (
    w.SpeechRecognition ??
    w.webkitSpeechRecognition
  );
}

export function voiceAction(
  input: string
) {
  switch (
    input
      .trim()
      .toLowerCase()
      .replace(/[.!?]+$/, "")
  ) {
    case "core read draft":
      return "draft";

    case "core read reply":
      return "reply";

    case "core cancel":
      return "cancel";

    default:
      return "dictate";
  }
}

type Props = {
  draft: string;

  reply?: string;

  append: (text: string) => void;

  listening: boolean;

  setListening: (
    value: boolean
  ) => void;
};

export default function CoreVoice({
  draft,
  reply,
  append,
  listening,
  setListening
}: Props) {
  const mic = useRef<Mic | null>(
    null
  );

  const speech =
    useRef<SpeechSynthesisUtterance | null>(
      null
    );

  const [input, setInput] =
    useState(false);

  const [output, setOutput] =
    useState(false);

  const [rate, setRate] =
    useState(1);

  const [status, setStatus] =
    useState("");

  function release() {
    const current = mic.current;

    mic.current = null;

    try {
      current?.abort();
    } catch {}

    if (speech.current) {
      speech.current = null;

      window.speechSynthesis.cancel();
    }
  }

  useEffect(() => {
    setInput(
      Boolean(recognition())
    );

    setOutput(
      Boolean(
        window.speechSynthesis &&
        window.SpeechSynthesisUtterance
      )
    );

    try {
      const saved = Number(
        localStorage.getItem(
          "core.voice.rate"
        )
      );

      if (
        [0.8, 1, 1.2].includes(saved)
      ) {
        setRate(saved);
      }
    } catch {}

    return release;
  }, []);

  function stop() {
    release();

    setListening(false);

    setStatus("Stopped.");
  }

  function read(text?: string) {
    stop();

    if (!output) {
      return setStatus(
        "Playback unavailable. Use the text below."
      );
    }

    if (!text?.trim()) {
      return setStatus(
        "Nothing to read yet."
      );
    }

    try {
      const item =
        new SpeechSynthesisUtterance(
          text
        );

      speech.current = item;

      item.lang = "en-ZA";

      item.rate = rate;

      const finish = (
        message: string
      ) => {
        if (speech.current !== item) {
          return;
        }

        speech.current = null;

        setStatus(message);
      };

      item.onend = () =>
        finish("Finished reading.");

      item.onerror = () =>
        finish(
          "Playback failed. Try the read button."
        );

      setStatus("Reading aloud…");

      window.speechSynthesis.speak(
        item
      );
    } catch {
      stop();

      setStatus(
        "Playback unavailable."
      );
    }
  }

  function listen() {
    stop();

    const Recognizer = recognition();

    if (!Recognizer) {
      return setStatus(
        "Please type your note."
      );
    }

    try {
      const session =
        new Recognizer();

      mic.current = session;

      session.lang = "en-ZA";

      session.onresult = e => {
        if (mic.current !== session) {
          return;
        }

        const text = Array
          .from(e.results)
          .filter(r => r.isFinal)
          .map(r => r[0].transcript)
          .join(" ")
          .trim();

        if (!text) return;

        stop();

        switch (voiceAction(text)) {
          case "cancel":
            return;

          case "draft":
            return read(draft);

          case "reply":
            return read(reply);
        }

        append(text);

        setStatus(
          "Review the draft before saving."
        );
      };

      session.onerror = () => {
        if (
          mic.current !== session
        ) {
          return;
        }

        stop();

        setStatus(
          "Could not hear you. Check microphone permission or type."
        );
      };

      session.onend = () => {
        if (
          mic.current !== session
        ) {
          return;
        }

        mic.current = null;

        setListening(false);

        setStatus(
          "No speech captured. Try again or type."
        );
      };

      setListening(true);

      setStatus("Listening…");

      session.start();
    } catch {
      stop();

      setStatus(
        "Microphone unavailable. Type your note below."
      );
    }
  }

  return (
    <aside className="space-y-3 rounded-xl border border-cyan-800 bg-slate-950/80 p-4">
      <h2 className="font-semibold text-cyan-200">
        CORE voice · English (SA)
      </h2>

      <p className="text-sm">
        Your browser may send speech
        or playback text to its voice
        provider. Avoid confidential
        details. Use Stop to interrupt.
      </p>

      {input ? (
        <p>
          Choose Listen and dictate,
          or say “Core read draft”,
          “Core read reply” or
          “Core cancel”.
        </p>
      ) : (
        <p>
          Use the keyboard for input.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-4 text-cyan-200">
        {input && (
          <button
            type="button"
            disabled={listening}
            onClick={listen}
          >
            Listen
          </button>
        )}

        {(input || output) && (
          <button
            type="button"
            onClick={stop}
          >
            Stop
          </button>
        )}

        {output && (
          <>
            <button
              type="button"
              onClick={() =>
                read(draft)
              }
            >
              Read draft
            </button>

            {reply && (
              <button
                type="button"
                onClick={() =>
                  read(reply)
                }
              >
                Read CORE reply
              </button>
            )}

            <select
              aria-label="Playback speed"
              className="bg-slate-900 p-2"
              value={rate}
              onChange={e => {
                setRate(
                  Number(
                    e.target.value
                  )
                );

                try {
                  localStorage.setItem(
                    "core.voice.rate",
                    e.target.value
                  );
                } catch {}
              }}
            >
              {[0.8, 1, 1.2].map(
                n => (
                  <option
                    key={n}
                    value={n}
                  >
                    {n}×
                  </option>
                )
              )}
            </select>
          </>
        )}
      </div>

      <p role="status">
        {status}
      </p>
    </aside>
  );
}
