import Link from "next/link";

export default function RetailNav({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <nav className="mx-auto max-w-4xl px-6 pt-6">
        <Link
          className="text-cyan-200 underline"

          href="/activate"
        >
          Retail licences and activation →
        </Link>
      </nav>

      {children}
    </>
  );
}
