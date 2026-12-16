import Link from "next/link";

export default function FinanceLayout({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <nav
        className="
          mx-auto
          flex
          max-w-5xl
          gap-6
          px-6
          text-cyan-200
          print:hidden
        "
      >
        <Link href="/admin/accounting">
          Payroll and VAT
        </Link>

        <Link href="/admin/accounting/intelligence">
          Financial intelligence
        </Link>
      </nav>

      {children}
    </>
  );
}
