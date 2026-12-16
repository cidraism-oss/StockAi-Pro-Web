import Link from "next/link";
import { catalogue } from "../../lib/store";
import DemoForm from "../../components/DemoForm";

export const dynamic = "force-dynamic";

export default async function DemoPage({
  searchParams
}: {
  searchParams: Promise<{
    appId?: string;
  }>;
}) {
  const { appId } = await searchParams;

  const items = await catalogue().catch(() => []);

  const app = items.find(
    p => p.id === appId && p.demo
  );

  return (
    <section className="glass-panel mx-auto my-12 max-w-xl space-y-5 p-7">
      <Link
        href="/solutions"
        className="text-cyan-200"
      >
        ← Software
      </Link>

      {app ? (
        <DemoForm
          key={app.id}
          id={app.id}
          name={app.name}
        />
      ) : (
        <h1 className="text-2xl">
          This demo is currently unavailable.
        </h1>
      )}
    </section>
  );
}
