import Link from "next/link";

export default function CustomerTools({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <nav className="mx-auto max-w-6xl px-6 py-2 text-cyan-200 underline">
        <Link href="/admin-portal/support">
          Support, enquiries and demos →
        </Link>
      </nav>

      {children}
    </>
  );
}
