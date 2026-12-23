import {
  FieldPath,
  FieldValue
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  AccessDenied,
  orderAccess,
  productionAccess
} from "@/lib/productionAccess";

import {
  safeId
} from "@/lib/projectFinance";

import {
  Blocked,
  fingerprint,
  readJson
} from "@/lib/uploadShield";

/* ==========================================
   STOCKAI-PRO WEBSITE ORDER PROCESSING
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

/* ==========================================
   VALIDATE CATALOGUE PRODUCT
   ========================================== */

function product(
  d: FirebaseFirestore.DocumentSnapshot
) {
  const {
    name,
    sku,
    currency,
    priceMinor
  } = d.data() ?? {};

  if (
    !safeId(d.id) ||

    typeof name !== "string" ||

    typeof sku !== "string" ||

    typeof currency !== "string" ||

    !/^[A-Z]{3}$/.test(currency) ||

    !Number.isSafeInteger(priceMinor) ||

    priceMinor < 0
  ) {
    throw new Blocked(
      "Product unavailable. Reload the catalogue.",
      409
    );
  }

  return {
    id: d.id,
    name,
    sku,
    currency,
    priceMinor
  };
}

/* ==========================================
   WEBSITE ORDER API
   ========================================== */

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

    const {
      action,
      project,
      after,
      customerKey,
      items,
      ticket,
      confirm
    } = await readJson(req, 32768);

    if (
      !safeId(project) ||

      ![
        "list",
        "submit"
      ].includes(action)
    ) {
      throw new Blocked(
        "Invalid request."
      );
    }

    const result = await db.runTransaction(
      async tx => {

        /* VERIFY WEBSITE AND CART ACCESS */

        const {
          root
        } = await orderAccess(
          db,
          tx,
          uid,
          uid,
          project
        );

        await productionAccess(
          db,
          tx,
          uid,
          uid,
          project,
          "read",
          "shop"
        );

        const catalogue =
          root.collection("catalogue");

        /* ==================================
           LOAD AVAILABLE PRODUCTS
           ================================== */

        if (action === "list") {
          if (
            after &&
            !safeId(after)
          ) {
            throw new Blocked(
              "Invalid page."
            );
          }

          const q = catalogue.orderBy(
            FieldPath.documentId()
          );

          const page = await tx.get(
            (
              after
                ? q.startAfter(after)
                : q
            ).limit(26)
          );

          return {
            rows: page.docs
              .slice(0, 25)
              .map(product),

            next:
              page.size > 25
                ? page.docs[24].id
                : ""
          };
        }

        /* ==================================
           VALIDATE ORDER SUBMISSION
           ================================== */

        if (
          confirm !== true ||

          typeof ticket !== "string" ||

          !/^[a-f0-9-]{36}$/.test(ticket) ||

          !safeId(customerKey) ||

          !Array.isArray(items) ||

          !items.length ||

          items.length > 25
        ) {
          throw new Blocked(
            "Check the customer reference and cart."
          );
        }

        const lines = items.map(item => {
          if (
            !safeId(item?.id) ||

            !Number.isSafeInteger(
              item.quantity
            ) ||

            item.quantity < 1 ||

            item.quantity > 9999
          ) {
            throw new Blocked(
              "Invalid product or quantity."
            );
          }

          const {
            id,
            quantity,
            priceMinor,
            currency,
            name,
            sku
          } = item;

          return {
            id,
            quantity,
            priceMinor,
            currency,
            name,
            sku
          };
        });

        /* PREVENT DUPLICATE PRODUCT LINES */

        if (
          new Set(
            lines.map(l => l.id)
          ).size !== lines.length
        ) {
          throw new Blocked(
            "Duplicate product."
          );
        }

        /* ==================================
           DUPLICATE ORDER PROTECTION
           ================================== */

        const id = fingerprint(
          JSON.stringify([
            uid,
            project,
            ticket
          ])
        );

        const digest = fingerprint(
          JSON.stringify([
            customerKey,
            lines
          ])
        );

        const audit = root
          .collection("auditEvents")
          .doc("order_" + id);

        const previous = await tx.get(
          audit
        );

        if (previous.exists) {
          if (
            previous.get("digest") !== digest
          ) {
            throw new Blocked(
              "This confirmation was already used.",
              409
            );
          }

          return {
            id
          };
        }

        /* ==================================
           LOAD AUTHORITATIVE PRODUCT PRICES
           ================================== */

        const docs = await tx.getAll(
          ...lines.map(l =>
            catalogue.doc(l.id)
          )
        );

        const currency =
          lines[0].currency;

        let totalMinor = 0;

        const now =
          FieldValue.serverTimestamp();

        const entries = docs.map(
          (doc, i) => {
            const p = product(doc);

            const l = lines[i];

            if (
              p.currency !== currency ||

              p.currency !== l.currency ||

              p.priceMinor !== l.priceMinor ||

              p.name !== l.name ||

              p.sku !== l.sku
            ) {
              throw new Blocked(
                "Catalogue changed or currencies differ. Reload and review.",
                409
              );
            }

            totalMinor +=
              p.priceMinor * l.quantity;

            if (
              !Number.isSafeInteger(
                totalMinor
              )
            ) {
              throw new Blocked(
                "Order total too large."
              );
            }

            return {
              orderId: id,

              productId: p.id,

              quantity: l.quantity,

              unitMinor: p.priceMinor,

              createdAt: now
            };
          }
        );

        /* ==================================
           CREATE ORDER HEADER
           ================================== */

        tx.create(
          root
            .collection("orders")
            .doc(id),

          {
            customerKey,

            totalMinor,

            currency,

            createdAt: now
          }
        );

        /* ==================================
           CREATE ORDER ITEMS
           ================================== */

        entries.forEach(
          (entry, i) => {
            tx.create(
              root
                .collection("orderItems")
                .doc(id + "_" + i),

              entry
            );
          }
        );

        /* ==================================
           CREATE AUDIT HISTORY
           ================================== */

        tx.create(
          audit,

          {
            actor: uid,

            action: "order_created",

            target: "orders/" + id,

            digest,

            createdAt: now
          }
        );

        return {
          id
        };
      }
    );

    return reply(result);

  } catch (e) {
    if (e instanceof Blocked) {
      return reply(
        {
          message: e.message
        },
        e.status
      );
    }

    if (e instanceof AccessDenied) {
      return reply(
        {
          message:
            "Check live website, catalogue and cart access."
        },
        403
      );
    }

    return reply(
      {
        message:
          "Order service unavailable. Retry with the same cart."
      },
      503
    );
  }
}
