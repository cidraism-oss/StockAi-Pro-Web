import WebsitePreviews from "@/components/WebsitePreviews";

import CreditWallet from "@/components/CreditWallet";

import PackageControls from "@/components/PackageControls";

import Link from "next/link";

import ServiceDesk from "../../components/ServiceDesk";

export default function CustomerLayout({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <nav
        className="mx-auto flex max-w-6xl flex-wrap gap-6 px-6 py-4 text-cyan-200 print:hidden"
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
      </nav>

      <WebsitePreviews />

      <PackageControls />

      <CreditWallet />

      {children}

      <ServiceDesk />
    </>
  );
}
