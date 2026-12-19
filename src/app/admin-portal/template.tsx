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

        className="mx-auto flex max-w-6xl flex-wrap gap-5 px-6 py-2 text-cyan-200 underline"
      >
        <Link href="/admin-portal/products">
          Manage software and pricing →
        </Link>

        <Link href="/admin-portal/guard">
          Build restrictions →
        </Link>

        <Link href="/admin-portal/library">
          Component library →
        </Link>

        <Link href="/admin-portal/ai-usage">
          AI usage and costs →
        </Link>
      </nav>

      {children}
    </>
  );
}
