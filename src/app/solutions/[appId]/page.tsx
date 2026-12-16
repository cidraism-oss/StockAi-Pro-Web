import { notFound } from "next/navigation";
import Catalogue from "../../../components/Catalogue";
import { catalogue } from "../../../lib/store";

export const dynamic = "force-dynamic";

export default async function ProductPage({
  params
}: {
  params: Promise<{ appId: string }>;
}) {
  const { appId } = await params;

  const items = await catalogue().catch(() => null);

  if (!items) {
    return (
      <p role="alert" className="p-10">
        Product temporarily unavailable.
      </p>
    );
  }

  const item = items.find(
    p => p.id === appId && p.details
  );

  if (!item) {
    notFound();
  }

  return <Catalogue items={[item]} detail />;
}
