"use client";

import {
  useEffect,
  useRef,
  useState
} from "react";

import {
  useLanguage
} from "../i18n/Language";

import {
  normalVoice
} from "../lib/voiceCommands";

import {
  voiceText
} from "../lib/voiceTranslations";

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

export function voiceAction(input: string) {
  switch (normalVoice(input)) {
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

export function useVoiceInput(
  receive: (text: string) => void,
  change?: (value: boolean) => void
) {
  const { lang } = useLanguage();

  const t = voiceText(lang);

  const mic = useRef<Mic | null>(null);

  const [available, availableSet] =
    useState(false);

  const [active, setActive] =
    useState(false);

  const [status, say] =
    useState("");

  function stop(message = "Stopped.") {
    const old = mic.current;

    mic.current = null;

    try {
      old?.abort();
    } catch {}

    if (old) change?.(false);

    setActive(false);
    say(message);
  }

  useEffect(() => {
    availableSet(Boolean(recognition()));

    const reset = () => stop("");

    const hide = () => {
      if (document.hidden) reset();
    };

    window.addEventListener(
      "stockai-voice",
      reset
    );

    document.addEventListener(
      "visibilitychange",
      hide
    );

    return () => {
      window.removeEventListener(
        "stockai-voice",
        reset
      );

      document.removeEventListener(
        "visibilitychange",
        hide
      );

      reset();
    };
  }, [lang]);

  function listen() {
    window.dispatchEvent(
      new Event("stockai-voice")
    );

    const C = recognition();

    if (!C) {
      return stop("Please type instead.");
    }

    try {
      const session = new C();

      mic.current = session;

      session.lang = t.locale;

      session.onresult = e => {
        if (mic.current !== session) {
          return;
        }

        const text = Array.from(e.results)
          .filter(r => r.isFinal)
          .map(r => r[0].transcript)
          .join(" ")
          .trim();

        if (text) {
          stop("");
          receive(text);
        }
      };

      session.onerror = () => {
        if (mic.current === session) {
          stop(
            "Check microphone permission or type."
          );
        }
      };

      session.onend = () => {
        if (mic.current === session) {
          stop(
            "No speech captured. Try again or type."
          );
        }
      };

      change?.(true);

      setActive(true);

      say("Listening…");

      session.start();
    } catch {
      stop(
        "Microphone unavailable. Please type."
      );
    }
  }

  return {
    available,
    active,
    status,
    say,
    stop,
    listen,
    t
  };
}

type Props = {
  draft: string;
  reply?: string;
  append: (text: string) => void;
  listening: boolean;
  setListening: (v: boolean) => void;
};

export default function CoreVoice({
  draft,
  reply,
  append,
  listening,
  setListening
}: Props) {
  const speech =
    useRef<SpeechSynthesisUtterance | null>(
      null
    );

  const [output, setOutput] =
    useState(false);

  const [rate, setRate] =
    useState(1);

  const v = useVoiceInput(
    text => {
      switch (voiceAction(text)) {
        case "cancel":
          return stop();

        case "draft":
          return read(draft);

        case "reply":
          return read(reply);

        default:
          append(text);

          v.say(
            "Review the draft before saving."
          );
      }
    },
    setListening
  );

  function silence() {
    if (speech.current) {
      speech.current = null;

      window.speechSynthesis.cancel();
    }
  }

  useEffect(() => {
    setOutput(
      Boolean(
        window.speechSynthesis &&
        window.SpeechSynthesisUtterance
      )
    );

    try {
      const n = Number(
        localStorage.getItem(
          "core.voice.rate"
        )
      );

      if ([0.8, 1, 1.2].includes(n)) {
        setRate(n);
      }
    } catch {}

    window.addEventListener(
      "stockai-voice",
      silence
    );

    return () => {
      window.removeEventListener(
        "stockai-voice",
        silence
      );

      silence();
    };
  }, []);

  function stop() {
    silence();
    v.stop();
  }

  function read(text?: string) {
    window.dispatchEvent(
      new Event("stockai-voice")
    );

    if (!output) {
      return v.say(
        "Playback unavailable. Use the text below."
      );
    }

    if (!text?.trim()) {
      return v.say(
        "Nothing to read yet."
      );
    }

    try {
      const item =
        new SpeechSynthesisUtterance(text);

      speech.current = item;

      item.lang = v.t.locale;
      item.rate = rate;

      const finish = (message: string) => {
        if (speech.current === item) {
          speech.current = null;
          v.say(message);
        }
      };

      item.onend = () =>
        finish("Finished reading.");

      item.onerror = () =>
        finish(
          "Playback failed. Try the read button."
        );

      v.say("Reading aloud…");

      window.speechSynthesis.speak(item);
    } catch {
      silence();

      v.say("Playback unavailable.");
    }
  }

  return (
    <aside className="space-y-3 rounded-xl border border-cyan-800 bg-slate-950/80 p-4">
      <h2 className="font-semibold text-cyan-200">
        CORE {v.t.voice} · {v.t.locale}
      </h2>

      <p className="text-sm">
        Your browser may send speech or playback
        text to its voice provider. Avoid
        confidential details.
      </p>

      <p>
        {v.available
          ? 'Dictate or say “Core read draft”, “Core read reply” or “Core cancel”.'
          : "Use the keyboard for input."}
      </p>

      <div className="flex flex-wrap items-center gap-4 text-cyan-200">
        {v.available && (
          <button
            type="button"
            disabled={listening || v.active}
            onClick={v.listen}
          >
            {v.t.listen}
          </button>
        )}

        {(v.available || output) && (
          <button
            type="button"
            onClick={stop}
          >
            {v.t.stop}
          </button>
        )}

        {output && (
          <>
            <button
              type="button"
              onClick={() => read(draft)}
            >
              Read draft
            </button>

            {reply && (
              <button
                type="button"
                onClick={() => read(reply)}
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
                  Number(e.target.value)
                );

                try {
                  localStorage.setItem(
                    "core.voice.rate",
                    e.target.value
                  );
                } catch {}
              }}
            >
              {[0.8, 1, 1.2].map(n => (
                <option key={n} value={n}>
                  {n}×
                </option>
              ))}
            </select>
          </>
        )}
      </div>

      <p role="status">
        {v.status}
      </p>
    </aside>
  );
}
