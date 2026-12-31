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

import Catalogue, {
  type Product
} from "./Catalogue";

/* ==========================================
   STOCKAI-PRO
   PUBLIC WEBSITE PRODUCT CATALOGUE
   ========================================== */

export const dynamic = "force-dynamic";

export const runtime = "nodejs";

/* ==========================================
   LOAD AUTHORISED CUSTOMER STOREFRONT
   ========================================== */

async function loadShop(release: string) {
  if (!/^[a-f0-9]{64}$/.test(release)) {
    return null;
  }

  const db = database();

  return db.runTransaction(
    async (tx) => {
      /* ====================================
         IDENTIFY WEBSITE RELEASE
         ==================================== */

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

      const publication =
        plan.get("publicCatalogue");

      const ids: unknown =
        publication?.productIds;

      const title: unknown =
        publication?.title;

      /* ====================================
         VERIFY CATALOGUE AUTHORISATION
         ==================================== */

      if (
        !safeId(owner) ||

        !safeId(project) ||

        publication?.enabled !== true ||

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

      /* ====================================
         VERIFY LIVE PRODUCTION ACCESS
         ==================================== */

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

      /* ====================================
         LOAD CUSTOMER FEATURE SETTINGS
         ==================================== */

      const [
        env,
        row
      ] = await tx.getAll(
        root,

        root
          .collection("_system")
          .doc("features-v1")
      );

      if (
        env.get("activeReviewId") !== release
      ) {
        return null;
      }

      const settings = featureSettings(
        row,
        env.get("schemaId"),
        approved
      );

      /* ====================================
         RETRIEVE APPROVED PUBLIC PRODUCTS
         ==================================== */

      const products: Product[] = [];

      if (ids.length) {
        const docs = await tx.getAll(
          ...ids.map(
            (id) =>
              root
                .collection("catalogue")
                .doc(id)
          )
        );

        for (const doc of docs) {
          const {
            name,
            sku,
            priceMinor,
            currency
          } = doc.data() ?? {};

          /* VERIFY PRODUCT DATA */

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

          /* PUBLIC PRODUCT INFORMATION */

          products.push({
            id: doc.id,

            ...(
              doc.get("imageId")
                ? {
                    imageId:
                      doc.get("imageId")
                  }
                : {}
            ),

            name,

            sku,

            priceMinor,

            currency
          });
        }
      }

      /* ====================================
         RETURN CUSTOMER STOREFRONT
         ==================================== */

      const cfg = await tx.get(
        root
          .collection("_system")
          .doc("fulfilment-v1")
      );

      return {
        shipping: options(
          cfg.get("settings") ?? empty,
          cfg.get("version") ?? ""
        ),

        title: title.trim(),

        products,

        cartEnabled:
          settings.enabled.includes("cart")
      };
    },

    {
      readOnly: true
    }
  );
}

/* ==========================================
   PUBLIC WEBSITE SHOP PAGE
   ========================================== */

export default async function ShopPage({
  params
}: {
  params: Promise<{
    release: string;
  }>;
}) {
  const { release } = await params;

  const shop = await loadShop(
    release
  ).catch((error) => {
    if (error instanceof AccessDenied) {
      return null;
    }

    throw error;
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
