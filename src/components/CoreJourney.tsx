"use client";

import {
  useState
} from "react";

const stages = [
  {
    team: "Business analyst",

    title: "Define the job",

    work:
      "CORE asks who approves a quote, what the driver must record and when finance may invoice.",

    result:
      "Only a signed delivery can enter the invoice queue."
  },

  {
    team: "Architect and cost planner",

    title: "Agree on the scope",

    work:
      "The plan connects a customer website, a driver app and an accounts dashboard. You review the build price, monthly costs and external services before work begins.",

    result:
      "One order number connects three products. Each team gets its own permissions."
  },

  {
    team: "Design and development",

    title: "Build a private demo",

    work:
      "CORE generates the screens, database structure and business rules. A sample order for 600 bins travels from the website to the driver’s phone.",

    result:
      "Order 024 appears in dispatch. Finance sees no invoice yet."
  },

  {
    team: "Quality and repair",

    title: "Catch a missed signature",

    work:
      "A simulated delivery arrives without a signature. If the software creates an invoice anyway, CORE holds the release, corrects the rule and runs both cases again.",

    result:
      "Unsigned orders stay on hold. Signed orders can proceed."
  },

  {
    team: "Release management",

    title: "Approve the release",

    work:
      "Your team tries the private demo and requests revisions. CORE checks the approved version before publishing and keeps a previous version available for recovery.",

    result:
      "Publication waits for your approval."
  },

  {
    team: "Technical support",

    title: "Resolve a fault",

    work:
      "A driver reports a failed upload. With permission, the app shares an error code and software version with CORE. It tests a repair separately and escalates repeated failures.",

    result:
      "The driver receives a status update. Changes to costs or access require approval."
  }
];

const roles = [
  [
    "Driver",
    "Your assigned stop is Windhoek depot. Record the signature to finish order 024."
  ],

  [
    "Accounts",
    "Order 024 is awaiting a signature. Invoicing is on hold."
  ],

  [
    "Manager",
    "Nine deliveries are ready to invoice. Three need signatures, including order 024."
  ]
];

export default function CoreJourney() {
  const [index, select] =
    useState(0);

  const [role, choose] =
    useState(0);

  const stage = stages[index];

  return (
    <section
      id="journey"
      lang="en"
      className="space-y-6"
    >
      {/* DEVELOPMENT EXPERIENCE */}

      <p
        className="
          font-mono
          text-xs
          uppercase
          tracking-widest
          text-cyan-200
        "
      >
        Interactive concept · Fictional data
      </p>

      <h2
        className="
          text-3xl
          font-bold
        "
      >
        From a spoken brief to a working order
      </h2>

      {/* EXAMPLE CUSTOMER REQUEST */}

      <blockquote
        className="
          border-l-2
          border-cyan-300
          pl-5
          text-xl
          text-slate-200
        "
      >
        “Let customers order online,
        send each job to a driver and
        invoice only after delivery
        is signed.”
      </blockquote>

      {/* INTERACTIVE DEVELOPMENT STAGES */}

      <div
        className="
          glass-panel
          grid
          gap-6
          p-5
          md:grid-cols-[1fr_2fr]
          md:p-8
        "
      >
        {/* STAGE SELECTION */}

        <div
          role="group"
          aria-label="Development stages"
          className="
            grid
            gap-2
          "
        >
          {stages.map((step, i) => (
            <button
              key={step.title}
              type="button"
              aria-pressed={index === i}
              aria-controls="stage-detail"
              onClick={() => select(i)}
              className="
                rounded-xl
                border
                border-white/15
                px-4
                py-3
                text-left
                text-sm
                hover:border-cyan-300
                aria-pressed:bg-cyan-200
                aria-pressed:text-slate-950
              "
            >
              0{i + 1} · {step.title}
            </button>
          ))}
        </div>

        {/* SELECTED STAGE INFORMATION */}

        <div
          className="
            flex
            flex-col
            justify-center
            gap-5
          "
        >
          <div
            id="stage-detail"
            aria-live="polite"
            aria-atomic="true"
            className="space-y-4"
          >
            {/* SPECIALIST DEPARTMENT */}

            <p
              className="
                text-sm
                text-violet-200
              "
            >
              {stage.team}
            </p>

            {/* STAGE TITLE */}

            <h3
              className="
                text-2xl
                font-bold
              "
            >
              {stage.title}
            </h3>

            {/* DEVELOPMENT PROCESS */}

            <p
              className="
                leading-7
                text-slate-200
              "
            >
              {stage.work}
            </p>

            {/* DEVELOPMENT RESULT */}

            <p
              className="
                rounded-xl
                bg-cyan-300/10
                p-4
                text-cyan-100
              "
            >
              {stage.result}
            </p>
          </div>

          {/* NEXT STAGE CONTROL */}

          <button
            type="button"
            onClick={() =>
              select(
                (index + 1) %
                stages.length
              )
            }
            className="
              self-start
              font-semibold
              text-cyan-200
              underline
              underline-offset-4
            "
          >
            {index === stages.length - 1
              ? "Restart example"
              : "Next stage →"}
          </button>
        </div>
      </div>

      {/* ROLE-BASED AI EXPERIENCE */}

      <div
        className="
          glass-panel
          space-y-5
          p-6
          sm:p-8
        "
      >
        <h3
          className="
            text-2xl
            font-bold
          "
        >
          One question, three levels of access
        </h3>

        <p>
          “What’s happening with order 024?”
          Choose a role to see a sample reply.
        </p>

        {/* EMPLOYEE ROLE SELECTOR */}

        <div
          role="group"
          aria-label="Sample roles"
          className="
            flex
            flex-wrap
            gap-3
          "
        >
          {roles.map(([name], i) => (
            <button
              key={name}
              type="button"
              aria-pressed={role === i}
              onClick={() => choose(i)}
              className="
                rounded-full
                border
                border-violet-300/50
                px-4
                py-2
                aria-pressed:bg-violet-200
                aria-pressed:text-slate-950
              "
            >
              {name}
            </button>
          ))}
        </div>

        {/* SIMULATED AI RESPONSE */}

        <p
          aria-live="polite"
          className="
            leading-7
            text-cyan-100
          "
        >
          {roles[role][1]}
        </p>
      </div>
    </section>
  );
}
