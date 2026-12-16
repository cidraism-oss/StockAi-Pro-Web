import Link from "next/link";

export default function AdminTools({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <nav className="mx-auto max-w-6xl px-6 py-3">
        <Link
          href="/partner-portal"
          className="text-cyan-200 underline"
        >
          Partner applications and outlets →
        </Link>
      </nav>

      {children}
    </>
  );
}
