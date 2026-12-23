import {
  FieldValue
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  safeId
} from "@/lib/projectFinance";

import {
  AccessDenied,
  productionAccess
} from "@/lib/productionAccess";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  validateRecord
} from "@/lib/businessRecords";

/* ==========================================
   STOCKAI-PRO
   CUSTOMER CATALOGUE PUBLICATION
   ========================================== */

function reply(
  data: object,
  status = 200
) {
  return Response.json(data, {
    status,

    headers: {
      "Cache-Control": "private, no-store"
    }
  });
}

export async function POST(
  req: Request
) {
  try {
    const user = await identity(req);

    if (user?.role !== "customer") {
      throw new AccessDenied();
    }

    const {
      db,
      uid
    } = user;

    const b = await readJson(
      req,
      32768
    );

    const {
      project,
      action
    } = b;

    if (
      !safeId(project) ||

      ![
        "load",
        "publish",
        "hide"
      ].includes(action)
    ) {
      throw new Blocked(
        "Invalid request."
      );
    }

    const result =
      await db.runTransaction(
        async tx => {

          /* VERIFY CUSTOMER WEBSITE ACCESS */

          const {
            root
          } = await productionAccess(
            db,
            tx,
            uid,
            uid,
            project,

            action === "load"
              ? "read"
              : "write",

            "shop"
          );

          /* IDENTIFY ACTIVE WEBSITE RELEASE */

          const release = (
            await tx.get(root)
          ).get("activeReviewId");

          const ref = db.doc(
            "coreWebsiteConversionPlans/" +
            release
          );

          const old = (
            await tx.get(ref)
          ).get("publicCatalogue");

          const version =
            old?.version ?? 0;

          const current = {
            release,

            version,

            enabled:
              old?.enabled === true,

            title:
              old?.title ?? "",

            productIds:
              old?.productIds ?? []
          };

          /* RETURN EXISTING PUBLICATION */

          if (action === "load") {
            return current;
          }

          /* PREVENT CONCURRENT OVERWRITES */

          if (
            b.release !== release ||

            b.version !== version ||

            !Number.isSafeInteger(version) ||

            version >= Number.MAX_SAFE_INTEGER
          ) {
            throw new Blocked(
              "Publication changed. Refresh first.",
              409
            );
          }

          const enabled =
            action === "publish";

          const title = enabled
            ? b.title
            : current.title;

          const ids = enabled
            ? b.productIds
            : current.productIds;

          /* VALIDATE SELECTED PRODUCTS */

          if (enabled) {
            if (
              typeof title !== "string" ||

              !title.trim() ||

              title.length > 160 ||

              !Array.isArray(ids) ||

              !ids.length ||

              ids.length > 100 ||

              !ids.every(safeId) ||

              new Set(ids).size !== ids.length
            ) {
              throw new Blocked(
                "Enter a title and select 1 to 100 products."
              );
            }

            const docs = await tx.getAll(
              ...ids.map(id =>
                root
                  .collection("catalogue")
                  .doc(id)
              )
            );

            for (const d of docs) {
              if (!d.exists) {
                throw new Blocked(
                  "A product was removed. Refresh first.",
                  409
                );
              }

              const {
                name,
                sku,
                priceMinor,
                currency
              } = d.data()!;

              validateRecord(
                "catalogue",

                {
                  name,
                  sku,
                  priceMinor,
                  currency
                }
              );
            }
          }

          /* SAVE PUBLIC CATALOGUE SETTINGS */

          const publication = {
            enabled,

            title: title.trim(),

            productIds: ids,

            version: version + 1
          };

          tx.update(
            ref,

            {
              publicCatalogue:
                publication
            }
          );

          /* RECORD PUBLICATION HISTORY */

          tx.create(
            root
              .collection("auditEvents")
              .doc(),

            {
              actor: uid,

              action: enabled
                ? "catalogue_published"
                : "catalogue_hidden",

              target:
                "shop/" + release,

              version:
                publication.version,

              createdAt:
                FieldValue.serverTimestamp()
            }
          );

          return {
            release,

            ...publication
          };
        }
      );

    return reply(result);

  } catch (e) {
    if (e instanceof AccessDenied) {
      return reply(
        {
          message:
            "Live catalogue unavailable."
        },
        403
      );
    }

    if (e instanceof Blocked) {
      return reply(
        {
          message: e.message
        },
        e.status
      );
    }

    return reply(
      {
        message:
          "Refresh to verify publication status."
      },
      503
    );
  }
}
