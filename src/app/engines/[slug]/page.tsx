import Link from "next/link";

import {
  notFound
} from "next/navigation";

import EnginePreview
  from "../../../components/EnginePreview";

import EngineCards
  from "../../../components/EngineCards";

import {
  Text
} from "../../../i18n/Language";

/* ==========================================
   DEVELOPMENT ENGINE DEFINITIONS
   ========================================== */

const engines = [

  /* ========================================
     WEBSITE DEVELOPMENT ENGINE
     ======================================== */

  {
    slug: "website",

    kind: "website",

    name: "Website",

    title:
      "Turn a visit into a clear enquiry.",

    intro:
      "Describe what you sell and how customers buy. CORE will plan a website with a voice assistant that can answer questions, collect requirements and prepare an enquiry for your team.",

    benefit:
      "Your sales team gets the quantity, product and delivery location together, saving a round of calls.",

    examples: [
      "A guesthouse helps visitors compare rooms and request dates.",

      "A manufacturer collects specifications before quoting for a bulk order."
    ],

    question:
      "What do you need for my quotation?",

    steps: [
      [
        "240 L wheelie bins",

        "Choose the quantity of green bins you need.",

        "Select 600 bins"
      ],

      [
        "600 green bins",

        "I have the quantity. Where should we deliver?",

        "Choose Windhoek"
      ],

      [
        "Enquiry ready",

        "I have 600 green bins for Windhoek. The sales team can now check freight and pricing.",

        "Start again"
      ]
    ]
  },

  /* ========================================
     APPLICATION DEVELOPMENT ENGINE
     ======================================== */

  {
    slug: "apps",

    kind: "apps",

    name: "Apps",

    title:
      "Give every field worker a clear next step.",

    intro:
      "Walk CORE through a typical shift. The Apps engine will plan mobile screens for assigned jobs, voice notes and delivery records, with access based on each employee’s role.",

    benefit:
      "Drivers can update dispatch at the delivery point without filling in the same information twice.",

    examples: [
      "A construction supervisor records an inspection and assigns a repair.",

      "A sales representative dictates meeting notes and schedules a follow-up."
    ],

    question:
      "What is the next step for order 024?",

    steps: [
      [
        "Next stop",

        "Head to Windhoek depot with 600 bins.",

        "Arrive at depot"
      ],

      [
        "Bay 4",

        "Confirm the quantity and collect a signature.",

        "Simulate signature"
      ],

      [
        "Delivery signed",

        "The delivery is complete. Dispatch can now see the signed record.",

        "Restart route"
      ]
    ]
  },

  /* ========================================
     SOFTWARE DEVELOPMENT ENGINE
     ======================================== */

  {
    slug: "software",

    kind: "software",

    name: "Software",

    title:
      "See which orders are ready to bill.",

    intro:
      "Tell CORE how your team manages stock, orders and approvals. The Software engine will plan dashboards and business rules around your workflow.",

    benefit:
      "Finance can identify missing documents before invoicing. A manager keeps control of final approval.",

    examples: [
      "A warehouse manager reviews low-stock items before approving a purchase.",

      "An accounts team checks signed deliveries before drafting invoices."
    ],

    question:
      "What can we invoice today?",

    steps: [
      [
        "Delivery summary",

        "Nine of twelve deliveries have signatures.",

        "Check exceptions"
      ],

      [
        "Three on hold",

        "Orders 024, 031 and 042 still need signatures. Nine qualify for drafting.",

        "Prepare nine drafts"
      ],

      [
        "Nine drafts ready",

        "The drafts await manager approval. The three unsigned orders remain on hold.",

        "Reset dashboard"
      ]
    ]
  },

  /* ========================================
     COMPLETE BUSINESS DEVELOPMENT ENGINE
     ======================================== */

  {
    slug: "complete-business",

    kind: "business",

    name: "Complete Business",

    title:
      "Follow one order from first click to finance.",

    intro:
      "Describe the whole business once. CORE will plan a connected website, employee apps and management software. Each assistant will work within its user’s permissions.",

    benefit:
      "Sales, dispatch and finance share one order reference. Each department can see when it is their turn to act.",

    examples: [
      "A distributor connects online quotations, delivery jobs and invoice approvals.",

      "A contractor turns a booking into a site visit, signed job card and payment request."
    ],

    question:
      "Where is order 024 now?",

    steps: [
      [
        "Website · Accepted",

        "The customer accepted the quote for 600 bins. Dispatch can assign a driver.",

        "Assign delivery"
      ],

      [
        "App · In transit",

        "The driver has the job. Finance is waiting for signed proof of delivery.",

        "Simulate signed delivery"
      ],

      [
        "Office · Ready to bill",

        "The signed record is attached to order 024. Finance can prepare an invoice.",

        "Replay order"
      ]
    ]
  }

] as const;

/* ==========================================
   PAGE PARAMETERS
   ========================================== */

type Props = {
  params: Promise<{
    slug: string;
  }>;
};

/* Only allow defined engine pages */

export const dynamicParams = false;

/* ==========================================
   AUTOMATIC PAGE GENERATION
   ========================================== */

export function generateStaticParams() {
  return engines.map(
    ({ slug }) => ({
      slug
    })
  );
}

/* ==========================================
   ENGINE LOOKUP
   ========================================== */

async function getEngine({
  params
}: Props) {
  const { slug } = await params;

  const engine = engines.find(
    (item) => item.slug === slug
  );

  if (!engine) {
    notFound();
  }

  return engine;
}

/* ==========================================
   SEARCH ENGINE METADATA
   ========================================== */

export async function generateMetadata(
  props: Props
) {
  const engine =
    await getEngine(props);

  return {
    title:
      engine.name + " Engine",

    description:
      engine.intro
  };
}

/* ==========================================
   DEVELOPMENT ENGINE PAGE
   ========================================== */

export default async function EnginePage(
  props: Props
) {
  const engine =
    await getEngine(props);

  return (
    <article
      className={
        "mx-auto max-w-7xl space-y-12 px-4 py-12 sm:px-8 engine-" +
        engine.kind
      }
    >
      {/* BACK NAVIGATION */}

      <Link
        href="/#engines"
        className="text-slate-200"
      >
        ← <Text id="engines" />
      </Link>

      {/* ======================================
          ENGINE INTRODUCTION
          ====================================== */}

      <div
        className="
          grid
          items-center
          gap-9
          lg:grid-cols-2
        "
      >
        <div>
          {/* ENGINE STATUS */}

          <p
            className="
              font-mono
              text-sm
              uppercase
              tracking-widest
              text-[color:var(--tone)]
            "
          >
            StockAI CORE ·{" "}
            <Text id="inDevelopment" />
          </p>

          {/* ENGINE NAME */}

          <h1
            className="
              my-5
              break-words
              text-4xl
              font-black
              sm:text-6xl
            "
          >
            <Text id={engine.kind} />
          </h1>

          {/* ENGINE DESCRIPTION */}

          <div lang="en">
            <h2
              className="
                text-2xl
                font-bold
                text-[color:var(--tone)]
              "
            >
              {engine.title}
            </h2>

            <p
              className="
                my-5
                text-lg
                leading-8
                text-slate-200
              "
            >
              {engine.intro}
            </p>

            <p
              className="
                leading-7
                text-slate-300
              "
            >
              {engine.benefit}
            </p>
          </div>

          {/* ==================================
              CUSTOMER ACTIONS
              ================================== */}

          <div
            className="
              mt-7
              flex
              flex-wrap
              items-center
              gap-5
            "
          >
            <Link
              href="/stockai-core#early-access"
              className="
                rounded-xl
                bg-[var(--tone)]
                px-5
                py-3
                font-bold
                text-slate-950
              "
            >
              <Text id="earlyAccess" /> →
            </Link>

            <Link
              href="/stockai-core"
              className="underline"
            >
              StockAI CORE
            </Link>
          </div>
        </div>

        {/* ====================================
            INTERACTIVE ENGINE PREVIEW
            ==================================== */}

        <EnginePreview
          key={engine.slug}
          kind={engine.kind}
          question={engine.question}
          steps={engine.steps}
        />
      </div>

      {/* ======================================
          INDUSTRY EXAMPLES
          ====================================== */}

      <section lang="en">
        <h2
          className="
            mb-5
            text-2xl
            font-bold
          "
        >
          How teams could use it
        </h2>

        <div
          className="
            grid
            gap-5
            md:grid-cols-2
          "
        >
          {engine.examples.map(
            (example) => (
              <p
                key={example}
                className="
                  glass-panel
                  p-6
                  leading-7
                "
              >
                {example}
              </p>
            )
          )}
        </div>
      </section>

      {/* ======================================
          EXPLORE OTHER ENGINES
          ====================================== */}

      <EngineCards />
    </article>
  );
}
