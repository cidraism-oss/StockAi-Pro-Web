"use client";

import Link from "next/link";
import { useState } from "react";
import { useLanguage } from "../i18n/Language";
import type { Product } from "../lib/store";

export default function Catalogue({
  items,
  detail = false
}: {
  items: Product[];
  detail?: boolean;
}) {
  const { t, money } = useLanguage();

  const [query, search] = useState("");
  const [industry, filter] = useState("");

  const matches = items.filter(
    p =>
      (!industry || p.industry === industry) &&
      [
        p.name,
        p.description,
        p.industry,
        ...p.features
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase())
  );

  return (
    <section className="mx-auto max-w-7xl space-y-7 px-4 py-12">
      {detail && (
        <Link href="/solutions">
          ← {t("solutions")}
        </Link>
      )}

      <h1 className="gradient-text text-4xl font-black sm:text-6xl">
        {detail ? items[0].name : t("solutions")}
      </h1>

      {items[0]?.preview && (
        <p className="text-cyan-200">
          Preview catalogue · Sample descriptions only.
          Live pricing and orders are offline.
        </p>
      )}

      {!detail && (
        <div className="flex flex-wrap gap-3">
          <input
            type="search"
            aria-label="Search products"
            placeholder="Search software or features"
            value={query}
            onChange={e => search(e.target.value)}
            className="min-w-0 flex-1 rounded-xl border border-white/20 bg-slate-950 p-3"
          />

          <select
            aria-label={t("industries")}
            value={industry}
            onChange={e => filter(e.target.value)}
            className="max-w-full rounded-xl border border-white/20 bg-slate-950 p-3"
          >
            <option value="">
              {t("industries")}
            </option>

            {Array.from(
              new Set(items.map(p => p.industry))
            ).map(i => (
              <option key={i}>{i}</option>
            ))}
          </select>
        </div>
      )}

      {!matches.length && (
        <p role="status">
          No matching products.
        </p>
      )}

      <div
        className={
          detail
            ? ""
            : "grid gap-5 md:grid-cols-2 xl:grid-cols-3"
        }
      >
        {matches.map(p => (
          <article
            key={p.id}
            className="glass-panel flex min-w-0 flex-col gap-4 p-6"
          >
            <p className="text-sm text-cyan-200">
              {p.industry}
              {p.popular && " · Popular"}
              {p.coming && " · Coming soon"}
            </p>

            {!detail && (
              <h2 className="text-3xl font-bold">
                {p.name}
              </h2>
            )}

            {p.images
              .slice(0, detail ? 6 : 1)
              .map((src, i) => (
                <img
                  key={i}
                  src={src}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  alt={
                    p.name + " preview " + (i + 1)
                  }
                  className="w-full rounded-xl object-contain"
                />
              ))}

            <p className="text-slate-200">
              {p.description}
            </p>

            <ul className="list-inside list-disc text-slate-300">
              {p.features
                .slice(0, detail ? undefined : 4)
                .map((f, i) => (
                  <li key={i}>{f}</li>
                ))}
            </ul>

            {!p.preview && !p.coming && (
              <div className="space-y-1 border-t border-white/15 pt-4">
                <strong>
                  {p.price === null
                    ? "Price pending"
                    : money(p.price) + " / month"}
                </strong>

                {p.setup !== null && (
                  <p>
                    {money(p.setup)} once-off setup
                  </p>
                )}

                {p.extra !== null && (
                  <p>
                    1 user included · {money(p.extra)}
                    {" "}per extra user monthly
                  </p>
                )}
              </div>
            )}

            <div className="mt-auto flex flex-wrap gap-4 text-cyan-200 underline">
              {!detail && p.details && (
                <Link href={"/solutions/" + p.id}>
                  View product
                </Link>
              )}

              {p.demo && (
                <Link href={"/demo?appId=" + p.id}>
                  30-minute demo
                </Link>
              )}

              {p.buy && (
                <Link href={"/quote?appId=" + p.id}>
                  Purchase
                </Link>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
