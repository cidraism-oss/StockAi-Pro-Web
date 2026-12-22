"use client";

import Link from "next/link";
import { useLanguage } from "../i18n/Language";

const engines = [
  [
    "website", "website",
    "Collect product details, quantities and delivery locations in one online quote request.",
    "M30 12H170V88H30Z M30 28H170 M40 20h2m6 0h2 M44 41h46v34H44Z M44 67l15-14 11 10 8-6 12 12 M104 44h50m-50 10h34 M104 65h39v10h-39Z"
  ],
  [
    "apps", "apps",
    "Guide drivers to their next stop and capture signatures on delivery.",
    "M84 6h32q8 0 8 8v72q0 8-8 8H84q-8 0-8-8V14q0-8 8-8Z M94 13h12 M96 87h8 M88 66V51h24V37 M106 31l5 5 9-11 M84 70a4 4 0 1 0 8 0a4 4 0 1 0-8 0"
  ],
  [
    "software", "software",
    "Check which deliveries have signed paperwork and prepare invoice drafts for approval.",
    "M30 12H170V88H30Z M57 12v76 M39 27h9m-9 11h9m-9 11h9 M71 26h34 M71 73V59h12v14Z M92 73V49h12v24Z M113 73V36h12v37Z M137 48l7 7 14-18"
  ],
  [
    "business", "complete-business",
    "Track one order from a website quote through the driver’s app to the finance team.",
    "M12 31h44v38H12Z M12 41h44 M23 51h20m-20 8h12 M56 50h28m-7-7 7 7-7 7 M84 21h32v58H84Z M95 28h10 M92 49l6 6 11-13 M116 50h28m-7-7 7 7-7 7 M144 26h44v48h-44Z M155 39h22m-22 10h22m-22 10h12"
  ]
] as const;

export default function EngineCards() {
  const { t } = useLanguage();

  return (
    <section id="engines" aria-labelledby="engines-title">
      <h2 id="engines-title" className="mb-5 text-3xl font-bold">
        {t("engines")}
      </h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {engines.map(([kind, slug, description, drawing], i) => (
          <Link
            key={slug}
            href={"/engines/" + slug}
            className={"engine-card glass-panel min-w-0 engine-" + kind}
          >
            <div className="flex h-full flex-col [overflow-wrap:anywhere]">
              <span className="font-mono text-xs tracking-wide text-[color:var(--tone)]">
                CORE / 0{i + 1} · {t("inDevelopment")}
              </span>
              <h3 className="my-4 text-xl font-bold">{t(kind)}</h3>
              <svg
                aria-hidden="true"
                viewBox="0 0 200 100"
                className="mb-4 w-full rounded-xl bg-slate-950/50 text-[color:var(--tone)]"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
              >
                <path d={drawing} />
              </svg>
              <p lang="en" className="mb-6 flex-1 leading-7 text-slate-300">
                {description}
              </p>
              <span className="text-sm font-semibold text-[color:var(--tone)]">
                {t("example")} <span aria-hidden="true">→</span>
              </span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
