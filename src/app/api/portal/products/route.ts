import {
  identity
} from "@/lib/identity";

import {
  productionAccess,
  AccessDenied
} from "@/lib/productionAccess";

import {
  readJson,
  Blocked
} from "@/lib/uploadShield";

import {
  safeId
} from "@/lib/projectFinance";

import {
  FieldValue
} from "firebase-admin/firestore";

export async function POST(
  req: Request
) {
  try {
    const u = await identity(req);

    if (u?.role !== "customer") {
      throw new AccessDenied();
    }

    const { db, uid } = u;

    const {
      project,
      id,
      version,
      confirm,
      release,
      publicationVersion
    } = await readJson(
      req,
      2048
    );

    if (
      !safeId(project) ||
      !safeId(id) ||
      !Number.isSafeInteger(version) ||
      confirm !== true ||
      typeof release !== "string" ||
      !/^[a-f0-9]{64}$/.test(release)
    ) {
      throw new Blocked(
        "Check the product."
      );
    }

    await db.runTransaction(
      async tx => {
        const { root } =
          await productionAccess(
            db,
            tx,
            uid,
            uid,
            project,
            "write",
            "shop"
          );

        const product = root
          .collection("catalogue")
          .doc(id);

        const plan = db.doc(
          "coreWebsiteConversionPlans/" +
          release
        );

        const [
          env,
          row,
          site
        ] = await tx.getAll(
          root,
          product,
          plan
        );

        const pub =
          site.get("publicCatalogue");

        if (
          env.get("activeReviewId") !==
            release ||

          site.get("owner") !== uid ||

          site.get("project") !==
            project ||

          !row.exists ||

          row.get("version") !==
            version ||

          (pub?.version ?? 0) !==
            publicationVersion
        ) {
          throw new Blocked(
            "Catalogue changed. Refresh first.",
            409
          );
        }

        const stock =
          row.get("stock");

        if (
          stock !== undefined &&
          (
            stock?.reserved !== 0 ||

            !Number.isSafeInteger(
              stock.onHand
            ) ||

            stock.onHand < 0
          )
        ) {
          throw new Blocked(
            "Resolve reservations and backorders before deletion.",
            409
          );
        }

        if (
          pub?.productIds?.includes(id)
        ) {
          const ids =
            pub.productIds.filter(
              (v: string) => v !== id
            );

          tx.update(plan, {
            publicCatalogue: {
              ...pub,

              productIds:
                ids,

              enabled:
                pub.enabled &&
                ids.length > 0,

              version:
                pub.version + 1
            }
          });
        }

        tx.delete(
          root
            .collection("_productImages")
            .doc(id)
        );

        tx.delete(product);

        tx.create(
          root
            .collection("auditEvents")
            .doc(),

          {
            actor:
              uid,

            action:
              "product_removed",

            target:
              product.path,

            createdAt:
              FieldValue.serverTimestamp()
          }
        );
      }
    );

    return Response.json({
      ok: true
    });
  } catch (e) {
    return Response.json(
      {
        message:
          e instanceof Blocked
            ? e.message
            : "Unable to remove product."
      },

      {
        status:
          e instanceof Blocked
            ? e.status
            : 403
      }
    );
  }
}
