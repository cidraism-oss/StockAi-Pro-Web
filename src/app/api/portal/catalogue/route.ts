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
  validateRecord,
  inventoryView,
  editInventory
} from "@/lib/businessRecords";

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

    const { db, uid } = user;

    const b = await readJson(
      req,
      32768
    );

    const {
      project,
      action
    } = b ?? {};

    if (
      !safeId(project) ||
      ![
        "load",
        "publish",
        "hide",
        "inventory"
      ].includes(action)
    ) {
      throw new Blocked(
        "Invalid request."
      );
    }

    const result =
      await db.runTransaction(
        async tx => {
          const { root } =
            await productionAccess(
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

          const release = (
            await tx.get(root)
          ).get("activeReviewId");

          const ref = db.doc(
            "coreWebsiteConversionPlans/" +
            release
          );

          const plan = await tx.get(ref);

          if (
            plan.get("owner") !== uid ||
            plan.get("project") !== project
          ) {
            throw new AccessDenied();
          }

          const old =
            plan.get("publicCatalogue");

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

          if (action === "load") {
            return current;
          }

          if (b.release !== release) {
            throw new Blocked(
              "Website changed. Refresh first.",
              409
            );
          }

          const audit = root
            .collection("auditEvents")
            .doc();

          const now =
            FieldValue.serverTimestamp();

          if (action === "inventory") {
            if (
              b.confirm !== true ||
              !safeId(b.id) ||
              !Number.isSafeInteger(
                b.version
              ) ||
              b.version < 1 ||
              b.version >=
                Number.MAX_SAFE_INTEGER
            ) {
              throw new Blocked(
                "Confirm the product and version."
              );
            }

            const product = root
              .collection("catalogue")
              .doc(b.id);

            const row =
              await tx.get(product);

            if (
              !row.exists ||
              row.get("version") !==
                b.version
            ) {
              throw new Blocked(
                "Product changed. Refresh first.",
                409
              );
            }

            const before =
              inventoryView(
                row.get("limits"),
                row.get("stock")
              );

            const inventory =
              editInventory(
                before,
                b.inventory
              );

            const next = b.version + 1;

            tx.update(product, {
              limits:
                inventory.limits,

              stock:
                inventory.stock ??
                FieldValue.delete(),

              lowStock:
                inventory.lowStock,

              version:
                next,

              updatedAt:
                now
            });

            tx.create(audit, {
              actor: uid,

              action:
                "inventory_updated",

              target:
                product.path,

              before,

              after:
                inventory,

              version:
                next,

              createdAt:
                now
            });

            return {
              version: next,
              inventory
            };
          }

          if (
            b.version !== version ||

            !Number.isSafeInteger(
              version
            ) ||

            version >=
              Number.MAX_SAFE_INTEGER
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

          if (enabled) {
            if (
              typeof title !== "string" ||
              !title.trim() ||
              title.length > 160 ||
              !Array.isArray(ids) ||
              !ids.length ||
              ids.length > 100 ||
              !ids.every(safeId) ||
              new Set(ids).size !==
                ids.length
            ) {
              throw new Blocked(
                "Enter a title and select 1 to 100 products."
              );
            }

            const docs =
              await tx.getAll(
                ...ids.map(
                  id =>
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

              inventoryView(
                d.get("limits"),
                d.get("stock")
              );
            }
          }

          const publication = {
            enabled,

            title:
              title.trim(),

            productIds:
              ids,

            version:
              version + 1
          };

          tx.update(ref, {
            publicCatalogue:
              publication
          });

          tx.create(audit, {
            actor: uid,

            action: enabled
              ? "catalogue_published"
              : "catalogue_hidden",

            target:
              "shop/" + release,

            version:
              publication.version,

            createdAt:
              now
          });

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
