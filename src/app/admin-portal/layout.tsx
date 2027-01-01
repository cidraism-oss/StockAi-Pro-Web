import WebsiteUpgrades from "@/components/WebsiteUpgrades";

import ShieldMonitor from "@/components/ShieldMonitor";

import PackageControls from "@/components/PackageControls";

import Link from "next/link";

import {
  Text
} from "../../i18n/Language";

/* ==========================================
   STOCKAI-PRO SUPER ADMIN NAVIGATION
   ========================================== */

export default function AdminLayout({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <nav
        aria-label="Administration"

        className="
          mx-auto
          flex
          max-w-6xl
          flex-wrap
          gap-5
          px-6
          py-3
          text-cyan-200
        "
      >
        {/* PLATFORM HOME */}

        <Link href="/">
          StockAI-Pro
        </Link>

        {/* ADMINISTRATIVE OVERVIEW */}

        <Link href="/admin-portal/overview">
          <Text id="dashboard" />
        </Link>

        {/* EXECUTIVE REPORTING */}

        <Link href="/admin-portal/executive-reports">
          Executive reports
        </Link>

        {/* CUSTOMER BUILD QUOTATIONS */}

        <Link href="/admin-portal">
          Build quotes
        </Link>

        {/* WEBSITE BUILD PRICING */}

        <Link href="/admin-portal/pricing">
          Build pricing
        </Link>

        {/* PRODUCT CONNECTIONS */}

        <Link href="/admin-portal/connections">
          Product connections
        </Link>

        {/* WEBSITE INTEGRATIONS */}

        <Link href="/admin-portal/website-integrations">
          Website integrations
        </Link>

        {/* BUILD RECOVERY */}

        <Link href="/admin-portal/recovery">
          Build recovery
        </Link>

        {/* WEBSITE REVISION RECOVERY */}

        <Link href="/admin-portal/revision-recovery">
          Revision recovery
        </Link>

        {/* SECURITY INCIDENTS */}

        <Link href="/admin-portal/security">
          Security incidents
        </Link>

        {/* AUTONOMOUS CORE INTELLIGENCE */}

        <Link href="/admin-portal/core-learning">
          CORE Intelligence
        </Link>

        {/* ASSISTANT PERFORMANCE */}

        <Link href="/admin-portal/preview-insights">
          Assistant insights
        </Link>

        {/* INTERNAL WEBSITE REVIEW */}

        <Link href="/admin-portal/internal-review">
          Website review
        </Link>
      </nav>

      {/* PLATFORM SECURITY MONITORING */}

      <ShieldMonitor />

      {/* ADMIN PACKAGE MANAGEMENT */}

      <PackageControls admin />

      {/* WEBSITE FEATURE UPGRADE MANAGEMENT */}

      <WebsiteUpgrades />

      {/* SELECTED ADMIN PAGE */}

      {children}
    </>
  );
}
