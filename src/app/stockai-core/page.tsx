import type {
  Metadata
} from "next";

import Link from "next/link";

import CoreJourney
  from "../../components/CoreJourney";

import CoreSignal
  from "../../components/CoreSignal";

import EngineCards
  from "../../components/EngineCards";

import {
  Text
} from "../../i18n/Language";

/* ==========================================
   PAGE METADATA
   ========================================== */

export const metadata: Metadata = {
  title: "StockAI CORE",

  description:
    "Explore the planned StockAI CORE development platform through an interactive delivery example and a voice preview."
};

/* ==========================================
   DEVELOPMENT ROADMAP
   ========================================== */

const roadmap = [
  [
    "Preview available",

    "Explore the development stages, sample assistant replies and voice playback on this page."
  ],

  [
    "Next milestone",

    "Connect the central planner to private website builds, budget checks and revision tracking."
  ],

  [
    "Planned expansion",

    "Add app packaging, business software, shared workflows and permission-controlled assistants."
  ],

  [
    "Launch target · 1 September 2027",

    "Release depends on reliability, security and customer acceptance testing."
  ]
];

/* ==========================================
   STOCKAI CORE PAGE
   ========================================== */

export default function CorePage() {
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
          MAIN INTRODUCTION
          ====================================== */}

      <section
        className="
          mx-auto
          max-w-4xl
          text-center
        "
      >
        <p
          className="
            text-sm
            uppercase
            tracking-widest
            text-cyan-200
          "
        >
          StockAI CORE ·{" "}
          <Text id="inDevelopment" />
        </p>

        <h1
          lang="en"
          className="
            my-6
            text-4xl
            font-black
            tracking-tight
            sm:text-6xl
          "
        >
          Describe your business.

          <br />

          <span className="gradient-text">
            See how the pieces connect.
          </span>
        </h1>

        <p
          lang="en"
          className="
            mx-auto
            max-w-3xl
            text-lg
            leading-8
            text-slate-200
          "
        >
          CORE is our planned AI development
          platform. Tell it how your team works.
          It will turn that brief into a plan
          for a website, an app or business
          software. Complete Business will
          connect all three.
        </p>

        {/* PRIMARY ACTIONS */}

        <div
          className="
            mt-8
            flex
            flex-wrap
            justify-center
            gap-4
          "
        >
          <Link
            href="#journey"
            className="
              rounded-xl
              bg-cyan-200
              px-5
              py-3
              font-bold
              text-slate-950
            "
          >
            <Text id="example" /> ↓
          </Link>

          <Link
            href="#early-access"
            className="
              rounded-xl
              border
              border-white/30
              px-5
              py-3
              font-bold
            "
          >
            <Text id="earlyAccess" />
          </Link>
        </div>
      </section>

      {/* ======================================
          INTERACTIVE DEVELOPMENT JOURNEY
          ====================================== */}

      <CoreJourney />

      {/* ======================================
          ANIMATED CENTRAL INTELLIGENCE
          AND VOICE INTERACTION
          ====================================== */}

      <CoreSignal />

      {/* ======================================
          INTELLIGENCE AND INFORMATION FLOW
          ====================================== */}

      <section
        lang="en"
        className="
          grid
          gap-5
          md:grid-cols-2
        "
      >
        {/* CUSTOMER INTELLIGENCE */}

        <div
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
            What stays with your business?
          </h2>

          <p
            className="
              mt-4
              leading-7
              text-slate-200
            "
          >
            Each product will have its own
            assistant. The design calls for
            separate customer workspaces and
            access checks on every action.

            A driver could update a delivery
            without seeing the company’s accounts.
          </p>
        </div>

        {/* CENTRAL CORE COMMUNICATION */}

        <div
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
            What goes back to CORE?
          </h2>

          <p
            className="
              mt-4
              leading-7
              text-slate-200
            "
          >
            The plan is to share only
            authorised information needed
            for support or upgrades.

            A failed upload could be diagnosed
            using a version number and an
            error code without sending the
            customer’s signature.
          </p>
        </div>
      </section>

      {/* ======================================
          DEVELOPMENT ENGINES
          ====================================== */}

      <EngineCards />

      {/* ======================================
          DEVELOPMENT ROADMAP
          ====================================== */}

      <section
        lang="en"
        id="roadmap"
      >
        <h2
          className="
            mb-6
            text-3xl
            font-bold
          "
        >
          Development roadmap
        </h2>

        <ol
          className="
            grid
            gap-5
            sm:grid-cols-2
          "
        >
          {roadmap.map(
            ([title, detail]) => (
              <li
                key={title}
                className="
                  border-l-2
                  border-violet-400
                  pl-5
                "
              >
                <h3
                  className="
                    font-bold
                    text-violet-200
                  "
                >
                  {title}
                </h3>

                <p
                  className="
                    mt-2
                    leading-7
                    text-slate-200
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
          EARLY ACCESS
          ====================================== */}

      <section
        id="early-access"
        className="
          glass-panel
          p-8
          text-center
        "
      >
        <h2
          className="
            text-3xl
            font-bold
          "
        >
          <Text id="earlyAccess" />
        </h2>

        <p
          lang="en"
          className="
            mx-auto
            my-5
            max-w-2xl
            leading-7
            text-slate-200
          "
        >
          Check the early-access page for
          registration updates. Custom orders
          and checkout remain paused.

          You can still explore our existing
          software catalogue.
        </p>

        <Link
          href="/early-access"
          className="
            mr-5
            inline-block
            rounded-xl
            bg-cyan-200
            px-5
            py-3
            font-bold
            text-slate-950
          "
        >
          <Text id="earlyAccess" /> →
        </Link>

        <Link
          href="/solutions"
          className="
            font-bold
            text-cyan-200
            underline
            underline-offset-4
          "
        >
          <Text id="solutions" /> →
        </Link>
      </section>
    </div>
  );
}
