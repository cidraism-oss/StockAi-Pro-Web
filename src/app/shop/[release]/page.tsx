import {
  options,
  empty
} from "@/lib/fulfilment";

import {
  notFound
} from "next/navigation";

import {
  database
} from "@/lib/store";

import {
  safeId
} from "@/lib/projectFinance";

import {
  AccessDenied,
  featureSettings,
  productionAccess
} from "@/lib/productionAccess";

import {
  availability
} from "@/lib/productInventory";

import Catalogue, {
  type Product
} from "./Catalogue";

export const dynamic = "force-dynamic";

export const runtime = "nodejs";

async function loadShop(
  release: string
) {
  if (
    !/^[a-f0-9]{64}$/.test(release)
  ) {
    return null;
  }

  const db = database();

  return db.runTransaction(
    async tx => {
      const plan = await tx.get(
        db.doc(
          "coreWebsiteConversionPlans/" +
          release
        )
      );

      const owner =
        plan.get("owner");

      const project =
        plan.get("project");

      const pub =
        plan.get("publicCatalogue");

      const ids: unknown =
        pub?.productIds;

      const title: unknown =
        pub?.title;

      if (
        !safeId(owner) ||

        !safeId(project) ||

        pub?.enabled !== true ||

        typeof title !== "string" ||

        !title.trim() ||

        title.length > 160 ||

        !Array.isArray(ids) ||

        ids.length > 100 ||

        !ids.every(safeId) ||

        new Set(ids).size !== ids.length
      ) {
        return null;
      }

      const {
        root,
        approved
      } = await productionAccess(
        db,
        tx,
        owner,
        owner,
        project,
        "read",
        "shop"
      );

      const [
        env,
        row,
        cfg,
        flags
      ] = await tx.getAll(
        root,

        root
          .collection("_system")
          .doc("features-v1"),

        root
          .collection("_system")
          .doc("fulfilment-v1"),

        db.doc("settings/coreEngines")
      );

      if (
        env.get("activeReviewId") !==
        release
      ) {
        return null;
      }

      const settings =
        featureSettings(
          row,
          env.get("schemaId"),
          approved
        );

      const products: Product[] = [];

      const docs = ids.length
        ? await tx.getAll(
            ...ids.map(
              id =>
                root
                  .collection("catalogue")
                  .doc(id)
            )
          )
        : [];

      for (const doc of docs) {
        const {
          name,
          sku,
          priceMinor,
          currency,
          imageId,
          stock,
          limits
        } = doc.data() ?? {};

        if (
          typeof name !== "string" ||

          !name.trim() ||

          name.length > 160 ||

          typeof sku !== "string" ||

          !/^[A-Z0-9][A-Z0-9._-]{0,63}$/.test(
            sku
          ) ||

          typeof currency !== "string" ||

          !/^[A-Z]{3}$/.test(currency) ||

          !Number.isSafeInteger(priceMinor) ||

          priceMinor < 0
        ) {
          continue;
        }

        try {
          const a = availability(
            stock,
            limits
          );

          const paused =
            stock !== undefined &&
            flags.get(
              "inventorySettlement"
            ) !== true;

          const cap =
            paused || !a.maxOrder
              ? 0
              : a.available === undefined
                ? a.maximum
                : a.maxOrder;

          products.push({
            id: doc.id,

            name,

            sku,

            priceMinor,

            currency,

            ...(
              imageId
                ? { imageId }
                : {}
            ),

            rules: {
              ...a,

              maxOrder:
                cap,

              paused
            }
          });
        } catch {
          continue;
        }
      }

      return {
        shipping:
          options(
            cfg.get("settings") ?? empty,
            cfg.get("version") ?? ""
          ),

        title:
          title.trim(),

        products,

        cartEnabled:
          settings.enabled.includes(
            "cart"
          )
      };
    },

    {
      readOnly: true
    }
  );
}

export default async function ShopPage({
  params
}: {
  params: Promise<{
    release: string;
  }>;
}) {
  const { release } =
    await params;

  const shop = await loadShop(
    release
  ).catch(e => {
    if (e instanceof AccessDenied) {
      return null;
    }

    throw e;
  });

  if (!shop) {
    notFound();
  }

  return (
    <Catalogue
      key={release}
      {...shop}
    />
  );
}
