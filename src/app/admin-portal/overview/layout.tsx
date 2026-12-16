import Link from "next/link";

export default function Management({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <nav
        aria-label="Management"
        className="mx-auto max-w-6xl px-6 py-3"
      >
        <Link
          className="text-cyan-200 underline"
          href="/admin-portal/overview/customers"
        >
          Manage customers →
        </Link>
      </nav>

      {children}
    </>
  );
}
