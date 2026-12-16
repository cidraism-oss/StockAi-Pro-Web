import Link from "next/link";

export default function AdminHome({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <nav className="mx-auto max-w-6xl px-6 pt-6">
        <Link
          className="text-cyan-200 underline"
          href="/rep-portal"
        >
          Sales opportunities and assignments →
        </Link>
      </nav>

      {children}
    </>
  );
}
