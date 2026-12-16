import Link from "next/link";

export default function OverviewTemplate({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <nav className="mx-auto max-w-6xl px-6 text-cyan-200 underline">
        <Link href="/admin-portal/overview/engines">
          Engine controls and build queue →
        </Link>
      </nav>

      {children}
    </>
  );
}
