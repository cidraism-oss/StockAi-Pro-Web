import Link from "next/link";

export default function InterviewTemplate({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      {children}

      <nav className="mx-auto max-w-3xl px-6 pb-8">
        <Link
          href="/brief"
          className="text-cyan-200 underline"
        >
          Review saved answers and
          confirm scope →
        </Link>

        <p className="mt-2">
          Save any edits first.
          The optional AI analyst
          is below.
        </p>
      </nav>
    </>
  );
}
