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

/* ==========================================
   STOCKAI-PRO WEBSITE ORDER MANAGEMENT
   ========================================== */

const transitions = new Map<
  string,
  string[]
>([
  [
    "requested",
    [
      "confirmed",
      "cancelled"
    ]
  ],

  [
    "confirmed",
    [
      "fulfilled",
      "cancelled"
    ]
  ],

  [
    "fulfilled",
    []
  ],

  [
    "cancelled",
    []
  ]
]);

/* ==========================================
   PRIVATE API RESPONSE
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
   CUSTOMER ORDER HISTORY API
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
      project,
      action,
      id,
      after,
      expected,
      next
    } = await readJson(req, 4096);

    /* VERIFY REQUEST */

    if (
      !safeId(project) ||

      ![
        "list",
        "detail",
        "update"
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

            action === "update"
              ? "write"
              : "read",

            "shop"
          );

          const orders =
            root.collection("orders");

          /* ==================================
             LOAD ORDER HISTORY
             ================================== */

          if (action === "list") {
            let query = orders.orderBy(
              "createdAt",
              "desc"
            );

            if (after) {
              if (!safeId(after)) {
                throw new Blocked(
                  "Invalid page."
                );
              }

              const cursor =
                await tx.get(
                  orders.doc(after)
                );

              if (!cursor.exists) {
                throw new Blocked(
                  "Refresh the order list.",
                  409
                );
              }

              query = query.startAfter(
                cursor
              );
            }

            const page = await tx.get(
              query.limit(11)
            );

            const docs =
              page.docs.slice(0, 10);

            const states = docs.length
              ? await tx.getAll(
                  ...docs.map(d =>
                    d.ref
                      .collection("_private")
                      .doc("checkout")
                  )
                )
              : [];

            return {
              rows: docs.map(
                (d, i) => ({
                  id: d.id,

                  customer:
                    d.get("customerKey"),

                  date:
                    d.get("createdAt")
                      .toMillis(),

                  total:
                    d.get("totalMinor"),

                  currency:
                    d.get("currency"),

                  status:
                    states[i].get("status") ??
                    "requested"
                })
              ),

              after:
                page.size > 10
                  ? docs[9].id
                  : ""
            };
          }

          /* ==================================
             VERIFY INDIVIDUAL ORDER
             ================================== */

          if (!safeId(id)) {
            throw new Blocked(
              "Invalid order."
            );
          }

          const ref = orders.doc(id);

          const info = ref
            .collection("_private")
            .doc("checkout");

          const [
            order,
            checkout
          ] = await tx.getAll(
            ref,
            info
          );

          if (!order.exists) {
            throw new Blocked(
              "Order unavailable.",
              404
            );
          }

          const status =
            checkout.get("status") ??
            "requested";

          const allowed =
            transitions.get(status) ?? [];

          /* ==================================
             UPDATE ORDER STATUS
             ================================== */

          if (action === "update") {
            if (
              status !== expected ||

              !allowed.includes(next)
            ) {
              throw new Blocked(
                "Status changed or action unavailable. Refresh orders.",
                409
              );
            }

            const now =
              FieldValue.serverTimestamp();

            /* PRESERVE EXISTING CONTACT
               AND PAYMENT INFORMATION */

            tx.set(
              info,

              {
                status: next,

                updatedAt: now,

                updatedBy: uid
              },

              {
                merge: true
              }
            );

            /* RECORD ORDER STATUS HISTORY */

            tx.create(
              root
                .collection("auditEvents")
                .doc(),

              {
                actor: uid,

                action:
                  "order_status_changed",

                target:
                  "orders/" + id,

                from: status,

                to: next,

                createdAt: now
              }
            );

            return {
              status: next
            };
          }

          /* ==================================
             LOAD ORDER LINE ITEMS
             ================================== */

          const items = await tx.get(
            root
              .collection("orderItems")
              .where(
                "orderId",
                "==",
                id
              )
              .limit(26)
          );

          if (
            !items.size ||

            items.size > 25 ||

            items.docs.some(
              d =>
                !safeId(
                  d.get("productId")
                )
            )
          ) {
            throw new Blocked(
              "Order lines require review.",
              409
            );
          }

          /* LOAD CURRENT PRODUCT NAMES */

          const products =
            await tx.getAll(
              ...items.docs.map(d =>
                root
                  .collection("catalogue")
                  .doc(
                    d.get("productId")
                  )
              )
            );

          /* ==================================
             RETURN ORDER DETAILS
             ================================== */

          return {
            status,

            allowed,

            name:
              checkout.get("name") ??
              "",

            email:
              checkout.get("email") ??
              "",

            payment:
              checkout.get("paymentStatus") ??
              "not recorded",

            lines: items.docs.map(
              (d, i) => ({
                id: d.id,

                product:
                  d.get("productId"),

                name:
                  products[i].get("name") ??
                  "Removed product",

                quantity:
                  d.get("quantity"),

                unit:
                  d.get("unitMinor")
              })
            )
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
            "Check website and catalogue access."
        },
        403
      );
    }

    return reply(
      {
        message:
          "Could not confirm the result. Refresh orders."
      },
      503
    );
  }
}
