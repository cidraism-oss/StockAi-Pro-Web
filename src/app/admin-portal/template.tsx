import Link from "next/link";

export default function AdminTemplate({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <nav
        aria-label="Catalogue management"
        className="mx-auto max-w-6xl px-6 py-2"
      >
        <Link
          className="text-cyan-200 underline"
          href="/admin-portal/products"
        >
          Manage software and pricing →
        </Link>
      </nav>

      {children}
    </>
  );
}
