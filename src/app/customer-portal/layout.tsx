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
        className="
          mx-auto
          max-w-6xl
          px-6
          py-4
          print:hidden
        "
      >
        <Link
          href="/financeai"
          className="
            text-cyan-200
            underline
          "
        >
          FinanceAI workspace →
        </Link>
      </nav>

      {children}

      <ServiceDesk />
    </>
  );
}
