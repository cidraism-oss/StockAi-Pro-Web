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
        <Link href="/">
          StockAI-Pro
        </Link>

        <Link href="/admin-portal/overview">
          <Text id="dashboard" />
        </Link>

        <Link href="/admin-portal">
          Build quotes
        </Link>

        <Link href="/admin-portal/pricing">
          Build pricing
        </Link>

        <Link href="/admin-portal/connections">
          Product connections
        </Link>

        <Link href="/admin-portal/website-integrations">
          Website integrations
        </Link>

        <Link href="/admin-portal/recovery">
          Build recovery
        </Link>

        <Link href="/admin-portal/revision-recovery">
          Revision recovery
        </Link>

        <Link href="/admin-portal/security">
          Security incidents
        </Link>

        <Link href="/admin-portal/core-learning">
          CORE Intelligence
        </Link>

        <Link href="/admin-portal/preview-insights">
          Assistant insights
        </Link>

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
