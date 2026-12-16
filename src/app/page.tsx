import Link from "next/link";

import LaunchCountdown from "../components/LaunchCountdown";

import EngineCards from "../components/EngineCards";

import CoreSignal from "../components/CoreSignal";

import {
  Text
} from "../i18n/Language";

const steps = [
  [
    "Describe your work",
    "Tell CORE what you need by voice or text."
  ],

  [
    "Review the plan",
    "Check features, integrations and ongoing costs."
  ],

  [
    "Try the demo",
    "Test a private build and request changes."
  ],

  [
    "Approve launch",
    "Confirm the release and manage it from your portal."
  ]
];

export default function HomePage() {
  return (
    <div
      className="
        mx-auto
        max-w-7xl
        space-y-16
        px-4
        py-12
        sm:px-8
      "
    >
      {/* ======================================
          STOCKAI CORE HERO
          ====================================== */}

      <section
        className="
          grid
          items-center
          gap-9
          lg:grid-cols-2
        "
      >
        <div>
          {/* DEVELOPMENT STATUS */}

          <p
            className="
              mb-4
              text-sm
              font-semibold
              uppercase
              tracking-widest
              text-cyan-200
            "
          >
            StockAI CORE ·{" "}
            <Text id="inDevelopment" />
          </p>

          {/* MAIN COMPANY SLOGAN */}

          <h1
            lang="en"
            className="
              text-4xl
              font-black
              leading-tight
              sm:text-6xl
            "
          >
            You imagine it.

            <br />

            We build it.

            <br />

            <span className="gradient-text">
              You run it by voice.
            </span>
          </h1>

          {/* INTRODUCTION */}

          <p
            lang="en"
            className="
              my-6
              max-w-xl
              text-lg
              leading-8
              text-slate-200
            "
          >
            We’re developing CORE to turn
            a conversation about your
            business into a website,
            an app or a complete software
            system. Custom orders are paused.
          </p>

          {/* PRIMARY ACTIONS */}

          <div
            className="
              flex
              flex-wrap
              gap-3
            "
          >
            <Link
              href="/stockai-core"
              className="
                rounded-xl
                bg-gradient-to-r
                from-blue-700
                to-violet-700
                px-5
                py-3
                font-bold
              "
            >
              StockAI CORE →
            </Link>

            <Link
              href="/solutions"
              className="
                rounded-xl
                border
                border-white/30
                bg-slate-950/60
                px-5
                py-3
                font-bold
              "
            >
              <Text id="solutions" /> →
            </Link>
          </div>
        </div>

        {/* LIVE COUNTDOWN */}

        <LaunchCountdown />
      </section>

      {/* ======================================
          DEVELOPMENT ENGINE PREVIEWS
          ====================================== */}

      <EngineCards />

      {/* ======================================
          CENTRAL AI INTELLIGENCE
          ====================================== */}

      <CoreSignal />

      {/* ======================================
          DEVELOPMENT PROCESS
          ====================================== */}

      <section lang="en">
        <h2
          className="
            mb-6
            text-3xl
            font-bold
          "
        >
          How CORE will work
        </h2>

        <ol
          className="
            grid
            gap-5
            sm:grid-cols-2
            lg:grid-cols-4
          "
        >
          {steps.map(
            (
              [title, detail],
              i
            ) => (
              <li
                key={title}
                className="
                  border-t
                  border-violet-300/40
                  py-4
                "
              >
                <span
                  className="
                    font-mono
                    text-cyan-300
                  "
                >
                  0{i + 1}
                </span>

                <h3
                  className="
                    my-3
                    text-lg
                    font-bold
                  "
                >
                  {title}
                </h3>

                <p
                  className="
                    text-slate-300
                  "
                >
                  {detail}
                </p>
              </li>
            )
          )}
        </ol>
      </section>

      {/* ======================================
          EXISTING SOFTWARE AND EARLY ACCESS
          ====================================== */}

      <div
        className="
          grid
          gap-5
          md:grid-cols-2
        "
      >
        {/* EXISTING SOFTWARE CATALOGUE */}

        <section
          className="
            glass-panel
            p-7
          "
        >
          <h2
            lang="en"
            className="
              text-2xl
              font-bold
            "
          >
            Looking for ready-made software?
          </h2>

          <p
            lang="en"
            className="
              my-4
              text-slate-300
            "
          >
            Browse existing products
            separately from the CORE previews.
          </p>

          <Link
            href="/solutions"
            className="
              font-bold
              text-cyan-200
            "
          >
            <Text id="software" /> →
          </Link>
        </section>

        {/* EARLY ACCESS */}

        <section
          className="
            glass-panel
            p-7
          "
        >
          <h2
            className="
              text-2xl
              font-bold
            "
          >
            <Text id="earlyAccess" />
          </h2>

          <p
            lang="en"
            className="
              my-4
              text-slate-300
            "
          >
            Check the latest plans for
            joining the CORE early-access
            programme.
          </p>

          <Link
            href="/stockai-core#early-access"
            className="
              font-bold
              text-violet-200
            "
          >
            StockAI CORE →
          </Link>
        </section>
      </div>
    </div>
  );
}
