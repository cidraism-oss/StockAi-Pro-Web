import WebsiteFeatures from "./WebsiteFeatures";

import RevisionUpdates from "@/components/RevisionUpdates";

import WebsitePreviews from "@/components/WebsitePreviews";

import CreditWallet from "@/components/CreditWallet";

import PackageControls from "@/components/PackageControls";

import Link from "next/link";

import ServiceDesk from "../../components/ServiceDesk";

/* ==========================================
   STOCKAI-PRO CUSTOMER PORTAL
   ========================================== */

export default function CustomerLayout({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      {/* CUSTOMER NAVIGATION */}

      <nav
        className="
          mx-auto
          flex
          max-w-6xl
          flex-wrap
          gap-6
          px-6
          py-4
          text-cyan-200
          print:hidden
        "
      >
        {/* BUSINESS KNOWLEDGE */}

        <Link
          href="/business-profile"

          className="underline"
        >
          Business knowledge →
        </Link>

        {/* WEBSITE DEVELOPMENT BRIEF */}

        <Link
          href="/interview"

          className="underline"
        >
          Start or resume a brief →
        </Link>

        {/* FINANCE AI */}

        <Link
          href="/financeai"

          className="underline"
        >
          FinanceAI workspace →
        </Link>

        {/* PROJECT MEMORY */}

        <Link
          href="/project-memory"

          className="underline"
        >
          Project memory →
        </Link>

        {/* BUSINESS INTELLIGENCE */}

        <Link
          href="/business-profile/intelligence"

          className="underline"
        >
          Business intelligence →
        </Link>

        {/* CUSTOMER STAFF ACCESS */}

        <Link
          href="/customer-portal/staff"

          className="underline"
        >
          Staff access →
        </Link>

        {/* MANUAL WEBSITE ORDER ENTRY */}

        <Link
          href="/customer-portal/orders"

          className="underline"
        >
          Record order →
        </Link>

        {/* WEBSITE ORDER HISTORY */}

        <Link
          href="/customer-portal/orders/history"

          className="underline"
        >
          Order history →
        </Link>
      </nav>

      {/* WEBSITE FEATURE MANAGEMENT */}

      <WebsiteFeatures />

      {/* WEBSITE REVISION UPDATES */}

      <RevisionUpdates />

      {/* WEBSITE PREVIEWS AND APPROVALS */}

      <WebsitePreviews />

      {/* SUBSCRIPTION MANAGEMENT */}

      <PackageControls />

      {/* CUSTOMER AI CREDIT WALLET */}

      <CreditWallet />

      {/* CUSTOMER DASHBOARD */}

      {children}

      {/* CUSTOMER SUPPORT */}

      <ServiceDesk />
    </>
  );
}
