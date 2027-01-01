import { FieldValue } from "firebase-admin/firestore";
import { identity } from "@/lib/identity";
import { safeId } from "@/lib/projectFinance";

import {
  AccessDenied,
  productionAccess
} from "@/lib/productionAccess";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  stockState,
  settleStock
} from "@/lib/paymentStock";

const reply = (
  data: object,
  status = 200
) =>
  Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store"
    }
  });

export async function POST(req: Request) {
  try {
    const user = await identity(req);

    if (user?.role !== "customer") {
      throw new AccessDenied();
    }

    const { db, uid } = user;

    const {
      project,
      action,
      id,
      after,
      expected,
      next
    } = await readJson(req, 4096);

    if (
      !safeId(project) ||
      !["list", "detail", "update"].includes(action)
    ) {
      throw new Blocked("Invalid request.");
    }

    const result =
      await db.runTransaction(async tx => {
        const { root } =
          await productionAccess(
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

        if (action === "list") {
          let query = orders.orderBy(
            "createdAt",
            "desc"
          );

          if (after) {
            if (!safeId(after)) {
              throw new Blocked("Invalid page.");
            }

            const cursor = await tx.get(
              orders.doc(after)
            );

            if (!cursor.exists) {
              throw new Blocked(
                "Refresh the order list.",
                409
              );
            }

            query = query.startAfter(cursor);
          }

          const page = await tx.get(
            query.limit(11)
          );

          const docs = page.docs.slice(0, 10);

          const states = docs.length
            ? await tx.getAll(
                ...docs.map(
                  d =>
                    d.ref
                      .collection("_private")
                      .doc("checkout")
                )
              )
            : [];

          return {
            rows: docs.map((d, i) => ({
              id: d.id,

              review:
                states[i].get("paymentReview") === true,

              courier:
                states[i].get("courierStatus") ?? "",

              payment:
                states[i].get("paymentStatus") ?? "",

              customer:
                d.get("customerKey"),

              date:
                d.get("createdAt").toMillis(),

              total:
                d.get("totalMinor"),

              currency:
                d.get("currency"),

              status:
                states[i].get("status") ??
                "requested"
            })),

            after:
              page.size > 10
                ? docs[9].id
                : ""
          };
        }

        if (!safeId(id)) {
          throw new Blocked("Invalid order.");
        }

        const ref = orders.doc(id);

        const info = ref
          .collection("_private")
          .doc("checkout");

        const [order, detail] =
          await tx.getAll(ref, info);

        if (!order.exists) {
          throw new Blocked(
            "Order unavailable.",
            404
          );
        }

        const status =
          detail.get("status") ?? "requested";

        const payment =
          detail.get("paymentStatus") ??
          "not recorded";

        const stock = await stockState(
          db,
          tx,
          order,
          detail
        );

        const review =
          detail.get("paymentReview") === true ||
          stock === "review";

        const allowed: string[] = [];

        if (
          !review &&
          (
            status === "requested" ||
            status === "confirmed"
          )
        ) {
          const paid =
            payment === "paid" &&
            (
              stock === "untracked" ||
              stock === "sold"
            );

          const offline =
            !detail.get("paymentReference") &&
            [
              "unpaid",
              "not recorded"
            ].includes(payment);

          const open =
            stock === "held" ||
            stock === "untracked";

          if (
            status === "requested" &&
            (
              paid ||
              (
                open &&
                (
                  offline ||
                  payment === "pending"
                )
              )
            )
          ) {
            allowed.push("confirmed");
          }

          if (
            status === "confirmed" &&
            (
              paid ||
              (
                offline &&
                open
              )
            )
          ) {
            allowed.push("fulfilled");
          }

          if (
            ![
              "paid",
              "paid_after_cancellation",
              "paid_stock_review"
            ].includes(payment) &&

            stock !== "sold"
          ) {
            allowed.push("cancelled");
          }
        }

        if (action === "update") {
          if (
            status !== expected ||
            !allowed.includes(next)
          ) {
            throw new Blocked(
              "Status, payment or stock changed. Refresh orders.",
              409
            );
          }

          const patch:
            Record<string, unknown> = {};

          if (
            next === "cancelled" &&
            stock !== "untracked"
          ) {
            const state = await settleStock(
              db,
              tx,
              order,
              detail,
              false
            );

            if (
              !["expired", "released"].includes(state)
            ) {
              throw new Blocked(
                "Review stock first.",
                409
              );
            }

            patch.stockSettlement = state;
          }

          if (
            next === "fulfilled" &&
            stock === "held"
          ) {
            if (
              await settleStock(
                db,
                tx,
                order,
                detail,
                true
              ) !== "sold"
            ) {
              throw new Blocked(
                "Stock hold expired.",
                409
              );
            }

            patch.stockSettlement = "sold";
          }

          const now =
            FieldValue.serverTimestamp();

          tx.set(
            info,

            {
              ...patch,

              status: next,

              updatedAt: now,

              updatedBy: uid
            },

            {
              merge: true
            }
          );

          tx.create(
            root.collection("auditEvents").doc(),

            {
              actor: uid,

              action:
                "order_status_changed",

              target:
                "orders/" + id,

              from: status,

              to: next,

              payment,

              ...patch,

              createdAt: now
            }
          );

          return {
            status: next,
            payment
          };
        }

        const items = await tx.get(
          root
            .collection("orderItems")
            .where("orderId", "==", id)
            .limit(26)
        );

        if (
          !items.size ||
          items.size > 25 ||
          items.docs.some(
            d => !safeId(d.get("productId"))
          )
        ) {
          throw new Blocked(
            "Order lines require review.",
            409
          );
        }

        const products = await tx.getAll(
          ...items.docs.map(
            d =>
              root
                .collection("catalogue")
                .doc(d.get("productId"))
          )
        );

        return {
          status,

          allowed,

          review,

          stock,

          payment,

          reference:
            detail.get("paymentReference") ?? "",

          fulfilment:
            detail.get("fulfilment") ?? null,

          courier:
            detail.get("courierStatus") ?? "",

          confirmedAt:
            detail
              .get("courierConfirmedAt")
              ?.toMillis() ?? 0,

          failures:
            detail.get("mailFailures") ?? [],

          name:
            detail.get("name") ?? "",

          email:
            detail.get("email") ?? "",

          lines: items.docs.map(
            (d, i) => ({
              id: d.id,

              product:
                d.get("productId"),

              name:
                detail
                  .get("receiptLines")
                  ?.find(
                    (l: { id: string }) =>
                      l.id === d.get("productId")
                  )?.name ??

                products[i].get("name") ??

                "Removed product",

              quantity:
                d.get("quantity"),

              unit:
                d.get("unitMinor")
            })
          )
        };
      });

    return reply(result);
  } catch (e) {
    if (e instanceof Blocked) {
      return reply(
        { message: e.message },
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
