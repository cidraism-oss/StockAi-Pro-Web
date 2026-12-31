import {
  database
} from "@/lib/store";

import {
  productionAccess
} from "@/lib/productionAccess";

import {
  safeId
} from "@/lib/projectFinance";

export const dynamic = "force-dynamic";

export async function GET(
  req: Request,

  {
    params
  }: {
    params: Promise<{
      release: string;
      product: string;
    }>;
  }
) {
  try {
    const {
      release,
      product
    } = await params;

    const imageId = new URL(
      req.url
    ).searchParams.get("v");

    if (
      !safeId(product) ||

      !/^[a-f0-9]{64}$/.test(release) ||

      !imageId ||

      !/^[a-f0-9]{64}$/.test(imageId)
    ) {
      throw Error();
    }

    const db = database();

    const bytes = await db.runTransaction(
      async (tx) => {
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

        if (
          !safeId(owner) ||

          !safeId(project) ||

          pub?.enabled !== true ||

          !Array.isArray(pub.productIds) ||

          !pub.productIds.includes(product)
        ) {
          throw Error();
        }

        const {
          root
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
          image
        ] = await tx.getAll(
          root,

          root
            .collection("catalogue")
            .doc(product),

          root
            .collection("_productImages")
            .doc(product)
        );

        if (
          env.get("activeReviewId") !== release ||

          row.get("imageId") !== imageId ||

          image.get("imageId") !== imageId ||

          !Buffer.isBuffer(
            image.get("bytes")
          )
        ) {
          throw Error();
        }

        return image.get("bytes");
      }
    );

    return new Response(
      new Uint8Array(bytes),

      {
        headers: {
          "Content-Type":
            "image/webp",

          "Cache-Control":
            "private, no-store",

          "X-Content-Type-Options":
            "nosniff"
        }
      }
    );
  } catch {
    return new Response(
      null,

      {
        status: 404
      }
    );
  }
}
