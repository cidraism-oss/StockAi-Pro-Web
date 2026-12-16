import Catalogue from "../../components/Catalogue";
import { catalogue } from "../../lib/store";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Ready-made software"
};

export default async function Solutions() {
  const items = await catalogue().catch(() => null);

  if (!items) {
    return (
      <p role="alert" className="p-10">
        Catalogue temporarily unavailable.
      </p>
    );
  }

  return <Catalogue items={items} />;
}
