import Link from "next/link";

export default function ReferralNav({
  children
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <nav className="mx-auto max-w-5xl px-6 py-3">
        <Link
          className="text-cyan-200 underline"
          href="/rep-portal/referrals"
        >
          Referral links and conversions →
        </Link>
      </nav>

      {children}
    </>
  );
}
