import WebsiteChecks from "./WebsiteChecks";

import DomainRegistration from "./DomainRegistration";

import SocialLinks from "./SocialLinks";

import type {
  Metadata
} from "next";

import Link from "next/link";

import WebsiteFeatures from "./WebsiteFeatures";

import InstallDashboard from "./InstallDashboard";

import MyWebsites from "./MyWebsites";

import WebsiteModules from "./WebsiteModules";

import WebsiteBilling from "./WebsiteBilling";

import Fulfilment from "./Fulfilment";

import MerchantPayments from "./MerchantPayments";

import RevisionUpdates from "@/components/RevisionUpdates";

import WebsitePreviews from "@/components/WebsitePreviews";

import CreditWallet from "@/components/CreditWallet";

import PackageControls from "@/components/PackageControls";

import ServiceDesk from "../../components/ServiceDesk";

/* ==========================================
   CUSTOMER PORTAL INSTALLATION METADATA
   ========================================== */

export const metadata: Metadata = {
  manifest:
    "/portal.webmanifest",

  icons: {
    apple:
      "/portal-icon?size=180"
  },

  appleWebApp: {
    capable:
      true,

    title:
      "StockAI-Pro"
  }
};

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
        <Link
          href="/business-profile"
          className="underline"
        >
          Business knowledge →
        </Link>

        <Link
          href="/interview"
          className="underline"
        >
          Start or resume a brief →
        </Link>

        <Link
          href="/financeai"
          className="underline"
        >
          FinanceAI workspace →
        </Link>

        <Link
          href="/project-memory"
          className="underline"
        >
          Project memory →
        </Link>

        <Link
          href="/business-profile/intelligence"
          className="underline"
        >
          Business intelligence →
        </Link>

        <Link
          href="/customer-portal/staff"
          className="underline"
        >
          Staff access →
        </Link>

        <Link
          href="/book/manage"
          className="underline"
        >
          Manage bookings →
        </Link>

        <Link
          href="/customer-portal/modules"
          className="underline"
        >
          Website modules →
        </Link>
      </nav>

      {/* CUSTOMER DASHBOARD INSTALLATION */}

      <InstallDashboard />

      {/* CUSTOMER LIVE WEBSITE ACCESS */}

      <MyWebsites />

      {/* ADVANCED WEBSITE MODULES */}

      <WebsiteModules />

      {/* SOCIAL MEDIA MANAGEMENT */}

      <SocialLinks />

      {/* CUSTOMER BILLING INFORMATION */}

      <WebsiteBilling />

      {/* WEBSITE AND OPTIONAL FEATURE MANAGEMENT */}

      <WebsiteFeatures />

      {/* WEBSITE COMMERCIAL CHECKS */}

      <WebsiteChecks />

      {/* DOMAIN REGISTRATION */}

      <DomainRegistration />

      {/* MERCHANT PAYMENT CONNECTIONS */}

      <MerchantPayments />

      {/* COLLECTION AND DELIVERY MANAGEMENT */}

      <Fulfilment />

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
