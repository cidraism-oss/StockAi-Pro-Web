import Link from "next/link";

export default function KnowledgeLayout({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <nav
        className="mx-auto flex max-w-4xl flex-wrap gap-6 p-6 text-cyan-200"
      >
        <Link href="/business-profile">
          Business profile
        </Link>

        <Link href="/business-profile/library">
          Knowledge library
        </Link>

        <Link href="/business-profile/enquiries">
          Preview enquiries
        </Link>

        <Link href="/business-profile/learning">
          Assistant learning
        </Link>

        <Link href="/business-profile/intelligence">
          Business intelligence
        </Link>

        <Link href="/business-profile/conversations">
          Conversations
        </Link>
      </nav>

      {children}
    </>
  );
}
