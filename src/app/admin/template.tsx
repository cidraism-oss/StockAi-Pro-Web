import Link from "next/link";

export default function AdminTools({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <nav className="mx-auto flex max-w-6xl flex-wrap gap-6 px-6 py-3 text-cyan-200 underline print:hidden">
        <Link href="/admin">
          Super Admin
        </Link>

        <Link href="/partner-portal">
          Partner applications and outlets →
        </Link>

        <Link href="/admin/accounting">
          Accounting and payroll →
        </Link>
      </nav>

      {children}
    </>
  );
}
