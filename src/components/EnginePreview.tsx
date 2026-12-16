"use client";

import {
  useEffect,
  useState
} from "react";

type Props = {
  kind:
    | "website"
    | "apps"
    | "software"
    | "business";

  question: string;

  steps: readonly (
    readonly [
      string,
      string,
      string
    ]
  )[];
};

export default function EnginePreview({
  kind,
  question,
  steps
}: Props) {
  const [index, setIndex] =
    useState(0);

  const [voice, setVoice] =
    useState("off");

  const [
    title,
    reply,
    action
  ] = steps[index];

  const phone = kind === "apps";

  /* ========================================
     VOICE CAPABILITY
     ======================================== */

  useEffect(() => {
    if (
      !window.speechSynthesis ||
      !window.SpeechSynthesisUtterance
    ) {
      return;
    }

    setVoice("ready");

    return () => {
      window.speechSynthesis.cancel();
    };
  }, []);

  /* ========================================
     VOICE PLAYBACK
     ======================================== */

  function speak() {
    if (voice === "playing") {
      window.speechSynthesis.cancel();

      setVoice("ready");

      return;
    }

    try {
      const line =
        new SpeechSynthesisUtterance(
          question +
          " ... " +
          reply
        );

      line.lang = "en-ZA";

      line.onend = () => {
        setVoice("ready");
      };

      line.onerror = (event) => {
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
        line
      );
    } catch {
      setVoice("error");
    }
  }

  return (
    <section
      lang="en"
      className="
        glass-panel
        min-w-0
        p-5
        sm:p-8
      "
    >
      {/* PREVIEW HEADER */}

      <div
        className="
          mb-5
          flex
          justify-between
          text-xs
          uppercase
          tracking-widest
        "
      >
        <span>
          Interactive sample
        </span>

        <span>
          {index + 1} / {steps.length}
        </span>
      </div>

      {/* PRODUCT DEVICE FRAME */}

      <div
        className={
          "mx-auto overflow-hidden border border-white/20 bg-slate-950 " +
          (
            phone
              ? "max-w-[280px] rounded-[32px] ring-4 ring-slate-700"
              : "rounded-2xl"
          )
        }
      >
        {/* SMARTPHONE OR DESKTOP HEADER */}

        {phone ? (
          <div
            className="
              mx-auto
              mt-3
              h-2
              w-16
              rounded-full
              bg-slate-700
            "
          />
        ) : (
          <div
            className="
              bg-white/10
              px-4
              py-2
              font-mono
              text-xs
            "
          >
            ● ● ●　{" "}

            {kind === "website"
              ? "northline.example"
              : "Northline / Operations"}
          </div>
        )}

        <div className="space-y-4 p-5">
          <div
            className="
              text-[color:var(--tone)]
            "
          >
            {/* ==============================
                WEBSITE ENGINE ILLUSTRATION
                ============================== */}

            {kind === "website" && (
              <svg
                viewBox="0 0 320 130"
                className="w-full"
                role="img"
                aria-label="Green wheelie bins"
              >
                <ellipse
                  cx="160"
                  cy="116"
                  rx="130"
                  ry="8"
                  fill="#1e293b"
                />

                {[46, 126, 206].map(
                  (x) => (
                    <g
                      key={x}
                      transform={
                        "translate(" +
                        x +
                        " 8)"
                      }
                    >
                      {/* BIN BODY */}

                      <path
                        d="M4 18H64L57 98H11Z"
                        fill="#137258"
                      />

                      {/* BIN LID */}

                      <path
                        d="M0 8H68V19H0ZM8 3H54V8H8Z"
                        fill="#47d8a2"
                      />

                      {/* BIN DETAILS */}

                      <path
                        d="M14 24L19 84M53 24L48 84"
                        stroke="#40b590"
                        strokeWidth="3"
                      />

                      {/* WHEELS */}

                      <circle
                        cx="14"
                        cy="100"
                        r="9"
                        fill="#475569"
                      />

                      <circle
                        cx="55"
                        cy="100"
                        r="9"
                        fill="#475569"
                      />
                    </g>
                  )
                )}
              </svg>
            )}

            {/* ==============================
                MOBILE APP ILLUSTRATION
                ============================== */}

            {phone && (
              <svg
                viewBox="0 0 220 150"
                role="img"
                aria-label="Illustrative delivery route"
              >
                {/* ROAD NETWORK */}

                <path
                  d="M0 40L220 120M0 120L220 30M40 0L95 150M190 0L130 150"
                  stroke="#334155"
                  strokeWidth="12"
                />

                {/* DELIVERY ROUTE */}

                <path
                  d="M30 120L110 74L184 30"
                  stroke="currentColor"
                  fill="none"
                  strokeWidth="4"
                  strokeDasharray="8 5"
                />

                {/* CURRENT LOCATION */}

                <circle
                  cx={
                    [30, 110, 184][index]
                  }
                  cy={
                    [120, 74, 30][index]
                  }
                  r="10"
                  fill="currentColor"
                />
              </svg>
            )}

            {/* ==============================
                SOFTWARE DASHBOARD
                ============================== */}

            {kind === "software" && (
              <div>
                <p
                  className="
                    text-4xl
                    font-black
                  "
                >
                  9 / 12
                </p>

                <p
                  className="
                    my-2
                    text-sm
                  "
                >
                  Signed deliveries
                </p>

                <div
                  className="
                    flex
                    gap-1
                  "
                  aria-hidden="true"
                >
                  {Array.from(
                    { length: 12 },
                    (_, i) => (
                      <span
                        key={i}
                        className={
                          "h-10 flex-1 rounded " +
                          (
                            i < 9
                              ? "bg-current"
                              : "bg-slate-700"
                          )
                        }
                      />
                    )
                  )}
                </div>
              </div>
            )}

            {/* ==============================
                COMPLETE BUSINESS WORKFLOW
                ============================== */}

            {kind === "business" && (
              <ol className="space-y-2">
                {[
                  "Website",
                  "Driver app",
                  "Office software"
                ].map((name, i) => (
                  <li
                    key={name}
                    className={
                      "rounded-xl border p-3 text-sm " +
                      (
                        i === index
                          ? "border-current bg-white/10"
                          : "border-white/10 text-slate-400"
                      )
                    }
                  >
                    {i < index
                      ? "✓ "
                      : i === index
                      ? "→ "
                      : "○ "}

                    {name} · 024
                  </li>
                ))}
              </ol>
            )}
          </div>

          {/* INTERACTIVE INFORMATION */}

          <div
            aria-live="polite"
            aria-atomic="true"
          >
            <h2
              className="
                text-xl
                font-bold
              "
            >
              {title}
            </h2>

            <p
              className="
                mt-2
                text-sm
                leading-6
                text-slate-300
              "
            >
              {reply}
            </p>
          </div>

          {/* NEXT INTERACTION */}

          <button
            type="button"
            onClick={() => {
              if (voice === "playing") {
                speak();
              }

              setIndex(
                (index + 1) %
                steps.length
              );
            }}
            className="
              w-full
              rounded-xl
              bg-[var(--tone)]
              px-3
              py-3
              font-bold
              text-slate-950
            "
          >
            {action} →
          </button>
        </div>
      </div>

      {/* VOICE ASSISTANT DEMONSTRATION */}

      <p
        className="
          mt-6
          text-lg
        "
      >
        “{question}”
      </p>

      {voice === "ready" ||
      voice === "playing" ? (
        <button
          type="button"
          onClick={speak}
          className="
            py-3
            text-cyan-200
            underline
          "
        >
          {voice === "playing"
            ? "Stop playback"
            : "Hear this example in English"}
        </button>
      ) : (
        <p
          className="
            py-3
            text-sm
          "
        >
          Text preview available
        </p>
      )}

      {/* DEMONSTRATION DISCLAIMER */}

      <p
        className="
          text-xs
          text-slate-400
        "
      >
        Fictional data. No orders,
        payments or messages are sent.
      </p>
    </section>
  );
}
