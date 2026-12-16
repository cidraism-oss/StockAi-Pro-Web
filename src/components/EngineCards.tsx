"use client";

import Link from "next/link";

import {
  useLanguage
} from "../i18n/Language";

const engines = [
  [
    "website",
    "website",
    "website",
    "Turn visits into bookings, enquiries and quote requests."
  ],

  [
    "apps",
    "apps",
    "apps",
    "Give your team mobile tools for jobs, routes and deliveries."
  ],

  [
    "software",
    "software",
    "software",
    "Manage stock, approvals and accounts in one workspace."
  ],

  [
    "business",
    "complete-business",
    "business",
    "Connect the customer website, team apps and office software."
  ]
] as const;

export default function EngineCards() {
  const { t } = useLanguage();

  return (
    <section id="engines">
      {/* SECTION HEADING */}

      <h2
        className="
          mb-5
          text-3xl
          font-bold
        "
      >
        {t("engines")}
      </h2>

      {/* ENGINE GRID */}

      <div
        className="
          grid
          gap-4
          sm:grid-cols-2
          lg:grid-cols-4
        "
      >
        {engines.map(
          (
            [
              name,
              slug,
              tone,
              description
            ],
            i
          ) => (
            <Link
              key={slug}
              href={"/engines/" + slug}
              className={
                "engine-card glass-panel engine-" +
                tone
              }
            >
              <div
                className="
                  flex
                  h-full
                  flex-col
                "
              >
                {/* ENGINE IDENTIFIER */}

                <span
                  className="
                    font-mono
                    text-xs
                    tracking-widest
                    text-[color:var(--tone)]
                  "
                >
                  CORE / 0{i + 1}
                </span>

                {/* ENGINE NAME */}

                <h3
                  className="
                    my-4
                    text-xl
                    font-bold
                  "
                >
                  {t(name)}
                </h3>

                {/* ENGINE DESCRIPTION */}

                <p
                  lang="en"
                  className="
                    mb-6
                    flex-1
                    leading-7
                    text-slate-300
                  "
                >
                  {description}
                </p>

                {/* ENGINE LINK */}

                <span
                  className="
                    text-sm
                    font-semibold
                    text-[color:var(--tone)]
                  "
                >
                  {t("example")} →
                </span>
              </div>
            </Link>
          )
        )}
      </div>
    </section>
  );
}
