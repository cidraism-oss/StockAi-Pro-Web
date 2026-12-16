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
          flex-wrap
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

        <Link href="/admin/accounting/payroll">
          Staff and payslips
        </Link>

        <Link href="/admin/accounting/reports">
          Financial reports
        </Link>

        <Link href="/admin/accounting/tax">
          SARS worksheets
        </Link>
      </nav>

      {children}
    </>
  );
}
