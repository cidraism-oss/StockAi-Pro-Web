"use client";

import Link from "next/link";

import {
  useLanguage
} from "../i18n/Language";

export default function Footer() {
  const { t } = useLanguage();

  function item(
    href: string,
    label: string
  ) {
    return (
      <Link
        href={href}
        className="
          block
          py-1.5
          text-slate-300
          hover:text-cyan-200
        "
      >
        {label}
      </Link>
    );
  }

  return (
    <footer
      className="
        mt-auto
        border-t
        border-white/10
        bg-[#050510]/90
        text-sm
      "
    >
      <div
        className="
          mx-auto
          grid
          max-w-7xl
          gap-8
          px-6
          py-12
          sm:grid-cols-2
          lg:grid-cols-4
        "
      >
        {/* COMPANY INFORMATION */}

        <div>
          <Link
            href="/"
            className="
              text-xl
              font-black
            "
          >
            StockAI
            <span className="text-violet-300">
              -Pro
            </span>
          </Link>

          {item(
            "/about",
            t("about")
          )}

          {item(
            "/industries",
            t("industries")
          )}

          {item(
            "/partners",
            t("partners")
          )}

          {item(
            "/careers",
            "Careers"
          )}
        </div>

        {/* DEVELOPMENT ENGINES */}

        <div>
          <h2
            className="
              mb-2
              font-bold
              text-cyan-200
            "
          >
            {t("engines")}
          </h2>

          {item(
            "/stockai-core",
            "StockAI CORE"
          )}

          {item(
            "/engines/website",
            t("website")
          )}

          {item(
            "/engines/apps",
            t("apps")
          )}

          {item(
            "/engines/software",
            t("software")
          )}

          {item(
            "/engines/complete-business",
            t("business")
          )}
        </div>

        {/* SOFTWARE AND ACCOUNTS */}

        <div>
          <h2
            className="
              mb-2
              font-bold
              text-cyan-200
            "
          >
            {t("solutions")}
          </h2>

          {item(
            "/solutions",
            t("software")
          )}

          {item(
            "/pricing",
            t("pricing")
          )}

          {item(
            "/get-started",
            t("getStarted")
          )}

          {item(
            "/activate",
            "Activate licence"
          )}

          {item(
            "/signin",
            t("signIn")
          )}
        </div>

        {/* SUPPORT AND LEGAL */}

        <div>
          <h2
            className="
              mb-2
              font-bold
              text-cyan-200
            "
          >
            {t("support")}
          </h2>

          {item(
            "/contact",
            t("contact")
          )}

          {item(
            "/stockai-core#early-access",
            t("earlyAccess")
          )}

          {item(
            "/privacy",
            "Privacy policy"
          )}

          {item(
            "/terms",
            "Terms and conditions"
          )}
        </div>
      </div>

      {/* COPYRIGHT */}

      <p
        className="
          border-t
          border-white/10
          px-16
          py-6
          text-center
          text-xs
          text-slate-400
        "
      >
        © {new Date().getUTCFullYear()} StockAI-Pro
      </p>
    </footer>
  );
}
