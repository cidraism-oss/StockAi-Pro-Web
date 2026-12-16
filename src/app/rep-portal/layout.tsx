import Link from "next/link";

export default function SalesLayout({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <nav className="mx-auto flex max-w-5xl flex-wrap gap-5 px-6 pt-5 text-cyan-200">
        <Link href="/rep-portal">
          Opportunities
        </Link>

        <Link href="/rep-portal/commissions">
          Commission statements
        </Link>
      </nav>

      {children}
    </>
  );
}
