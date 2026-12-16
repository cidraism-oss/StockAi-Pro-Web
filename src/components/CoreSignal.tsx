"use client";

import {
  useEffect,
  useState
} from "react";

import {
  useLanguage
} from "../i18n/Language";

const question =
  "Which deliveries still need my attention?";

const answer =
  "Three deliveries are waiting for signatures. The other nine are ready for invoicing.";

export default function CoreSignal() {
  const { t } = useLanguage();

  const [voice, setVoice] =
    useState("off");

  const [moving, setMoving] =
    useState(true);

  useEffect(() => {
    if (
      !(
        "speechSynthesis" in window &&
        "SpeechSynthesisUtterance" in window
      )
    ) {
      return;
    }

    setVoice("ready");

    return () => {
      window.speechSynthesis.cancel();
    };
  }, []);

  function speak() {
    if (voice === "playing") {
      window.speechSynthesis.cancel();

      setVoice("ready");

      return;
    }

    try {
      const message =
        new SpeechSynthesisUtterance(
          question +
          " ... " +
          answer
        );

      message.lang = "en-ZA";

      message.onend = () => {
        setVoice("ready");
      };

      message.onerror = (event) => {
        setVoice(
          [
            "canceled",
            "interrupted"
          ].includes(event.error)
            ? "ready"
            : "error"
        );
      };

      setVoice("playing");

      window.speechSynthesis.speak(
        message
      );
    } catch {
      setVoice("error");
    }
  }

  return (
    <section
      className="
        glass-panel
        grid
        items-center
        gap-6
        p-6
        sm:p-10
        md:grid-cols-2
      "
    >
      {/* CENTRAL INTELLIGENCE VISUAL */}

      <div className="text-center">
        <div
          className="
            relative
            mx-auto
            aspect-square
            w-full
            max-w-[300px]
          "
        >
          <svg
            viewBox="0 0 320 320"
            className="absolute inset-0"
            aria-hidden="true"
          >
            {[140, 110, 80].map(
              (r, i) => (
                <g
                  key={r}
                  className="
                    origin-center
                    motion-safe:animate-spin
                  "
                  style={{
                    animationDuration:
                      18 + i * 7 + "s",

                    animationDirection:
                      i === 1
                        ? "reverse"
                        : "normal",

                    animationPlayState:
                      moving
                        ? "running"
                        : "paused"
                  }}
                >
                  {/* ROTATING ENERGY RINGS */}

                  <circle
                    cx="160"
                    cy="160"
                    r={r}
                    fill="none"
                    stroke={
                      i === 1
                        ? "#a78bfa"
                        : "#67e8f9"
                    }
                    strokeOpacity=".6"
                    strokeDasharray="35 7 3 7"
                  />

                  {/* ENERGY NODES */}

                  <circle
                    cx="160"
                    cy={160 - r}
                    r="5"
                    fill="#a5f3fc"
                  />

                  <circle
                    cx={160 + r}
                    cy="160"
                    r="3"
                    fill="#c4b5fd"
                  />
                </g>
              )
            )}
          </svg>

          {/* CORE CENTRE */}

          <div
            className="
              absolute
              inset-[30%]
              grid
              place-items-center
              rounded-full
              border
              border-cyan-200/60
              bg-indigo-950
              font-black
              tracking-widest
              text-cyan-100
              shadow-[0_0_55px_#6550ff]
            "
          >
            CORE
          </div>
        </div>

        {/* ANIMATION CONTROL */}

        <button
          type="button"
          lang="en"
          onClick={() =>
            setMoving(!moving)
          }
          className="
            text-xs
            text-slate-300
            underline
            motion-reduce:hidden
          "
        >
          {moving
            ? "Pause rings"
            : "Resume rings"}
        </button>
      </div>

      {/* VOICE INTERACTION EXAMPLE */}

      <div lang="en">
        <p
          className="
            text-sm
            text-cyan-200
          "
        >
          Voice preview · Sample data
        </p>

        <h2
          className="
            my-4
            text-3xl
            font-bold
          "
        >
          An assistant in every product
        </h2>

        <p
          className="
            leading-7
            text-slate-300
          "
        >
          We plan to give each product
          a voice assistant that can work
          with the records your role
          allows you to see.
        </p>

        {/* CUSTOMER QUESTION */}

        <blockquote
          className="
            my-5
            border-l-2
            border-cyan-300
            pl-4
            text-xl
          "
        >
          “{question}”
        </blockquote>

        {/* AI RESPONSE */}

        <p
          className="
            mb-5
            text-indigo-200
          "
        >
          {answer}
        </p>

        {/* VOICE PLAYBACK */}

        {voice === "off" ||
        voice === "error" ? (
          <p className="text-sm">
            Text preview only on this device.
          </p>
        ) : (
          <button
            type="button"
            onClick={speak}
            className="
              rounded-xl
              bg-cyan-300
              px-5
              py-3
              font-bold
              text-slate-950
            "
          >
            {voice === "playing"
              ? "Stop"
              : "▶ " +
                t("example") +
                " · English"}
          </button>
        )}
      </div>
    </section>
  );
}
