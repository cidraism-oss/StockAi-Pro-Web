import Link from "next/link";

export default function PartnerTools({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <nav className="mx-auto flex max-w-4xl flex-wrap gap-4 px-6 pt-3 text-cyan-200">
        <Link href="/partner-portal">
          Partner accounts
        </Link>

        <Link href="/partner-portal/performance">
          Outlet performance →
        </Link>
      </nav>

      {children}
    </>
  );
}
