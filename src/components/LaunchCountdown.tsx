"use client";

import {
  useEffect,
  useState
} from "react";

import {
  useLanguage
} from "../i18n/Language";

const launch =
  "2027-09-01T00:00:00+02:00";

const target = Date.parse(launch);

const units = [
  "days",
  "hours",
  "minutes",
  "seconds"
] as const;

export default function LaunchCountdown() {
  const {
    t,
    date,
    number
  } = useLanguage();

  const [left, setLeft] =
    useState<number | null>(null);

  const [paused, setPaused] =
    useState(false);

  useEffect(() => {
    let timer = 0;

    function tick() {
      clearTimeout(timer);

      if (document.hidden) {
        return;
      }

      const ms =
        target - Date.now();

      setLeft(
        Math.max(
          0,
          Math.ceil(ms / 1000)
        )
      );

      if (ms > 0 && !paused) {
        timer = window.setTimeout(
          tick,
          ms % 1000 + 15
        );
      }
    }

    tick();

    if (!paused) {
      document.addEventListener(
        "visibilitychange",
        tick
      );
    }

    return () => {
      clearTimeout(timer);

      document.removeEventListener(
        "visibilitychange",
        tick
      );
    };
  }, [paused]);

  const s = left ?? 0;

  const values = [
    Math.floor(s / 86400),
    Math.floor(s / 3600) % 24,
    Math.floor(s / 60) % 60,
    s % 60
  ];

  return (
    <section
      className="
        glass-panel
        p-4
        text-center
        sm:p-7
      "
    >
      {/* LAUNCH DATE */}

      <p
        className="
          text-sm
          text-cyan-200
        "
      >
        <span lang="en">
          Launch target
        </span>

        {" · "}

        <time dateTime={launch}>
          {date(target)} · 00:00 SAST
        </time>
      </p>

      {/* COUNTDOWN */}

      {left === 0 ? (
        <p
          className="mt-4"
          lang="en"
        >
          Target date reached.
          Launch confirmation pending.
        </p>
      ) : (
        <>
          <div
            role="timer"
            aria-live="off"
            className="
              my-5
              grid
              grid-cols-[1.35fr_1fr_1fr_1fr]
              gap-1
              sm:gap-3
            "
          >
            {units.map((unit, i) => (
              <div
                key={unit}
                className="
                  min-w-0
                  rounded-xl
                  border
                  border-white/10
                  bg-black/30
                  py-4
                "
              >
                <strong
                  className="
                    block
                    text-3xl
                    font-black
                    tabular-nums
                    sm:text-5xl
                  "
                >
                  {left === null
                    ? "–"
                    : number(
                        values[i]
                      ).padStart(2, "0")}
                </strong>

                <span
                  className="
                    block
                    break-words
                    text-[10px]
                    text-blue-200
                    sm:text-xs
                  "
                >
                  {t(unit)}
                </span>
              </div>
            ))}
          </div>

          {/* COUNTDOWN CONTROL */}

          <button
            type="button"
            lang="en"
            onClick={() =>
              setPaused(!paused)
            }
            className="
              text-xs
              text-slate-300
              underline
              underline-offset-4
            "
          >
            {paused
              ? "Resume countdown"
              : "Pause countdown"}
          </button>
        </>
      )}
    </section>
  );
}
