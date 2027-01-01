import {
  isIP
} from "node:net";

import {
  FieldValue
} from "firebase-admin/firestore";

import {
  database
} from "@/lib/store";

import {
  safeId
} from "@/lib/projectFinance";

import {
  AccessDenied,
  orderAccess
} from "@/lib/productionAccess";

import {
  Blocked,
  fingerprint,
  readJson
} from "@/lib/uploadShield";

import {
  quote,
  empty
} from "@/lib/fulfilment";

import {
  quantity
} from "@/lib/productQuantity";

import {
  availability
} from "@/lib/productInventory";

import {
  reservation
} from "@/lib/stockReservation";

import {
  issuePurchase,
  checkPurchase
} from "@/lib/purchaseVerification";

import {
  deliverCode
} from "@/lib/verificationDelivery";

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
    const {
      release,
      ticket,
      name,
      email,
      items,
      choice,
      confirm,
      action,
      code
    } = await readJson(
      req,
      32768
    );

    if (
      typeof release !== "string" ||

      !/^[a-f0-9]{64}$/.test(release) ||

      typeof ticket !== "string" ||

      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
        ticket
      ) ||

      ![
        "send",
        "confirm"
      ].includes(action) ||

      (
        action === "confirm" &&
        confirm !== true
      ) ||

      !Array.isArray(items) ||

      !items.length ||

      items.length > 25
    ) {
      throw new Blocked(
        "Check your cart and verification step."
      );
    }

    if (
      typeof name !== "string" ||

      !name.trim() ||

      name.length > 100 ||

      /[\x00-\x1f\x7f]/.test(name) ||

      typeof email !== "string" ||

      email.length > 254 ||

      !/^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(
        email
      )
    ) {
      throw new Blocked(
        "Enter your name and one valid email address."
      );
    }

    const lines = items.map(
      item => {
        if (
          !safeId(item?.id) ||

          !Number.isSafeInteger(
            item.quantity
          ) ||

          item.quantity < 1 ||

          item.quantity > 9999 ||

          !Number.isSafeInteger(
            item.priceMinor
          ) ||

          item.priceMinor < 0 ||

          typeof item.currency !==
            "string" ||

          !/^[A-Z]{3}$/.test(
            item.currency
          ) ||

          typeof item.name !== "string" ||

          !item.name.trim() ||

          item.name.length > 160 ||

          typeof item.sku !== "string" ||

          !/^[A-Z0-9][A-Z0-9._-]{0,63}$/.test(
            item.sku
          )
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
      }
    );

    const currency =
      lines[0].currency;

    if (
      new Set(
        lines.map(l => l.id)
      ).size !== lines.length ||

      lines.some(
        l => l.currency !== currency
      )
    ) {
      throw new Blocked(
        "Use one line per product and one currency."
      );
    }

    const ip = req.headers
      .get("x-vercel-forwarded-for")
      ?.split(",")[0]
      .trim();

    if (
      process.env.NODE_ENV ===
        "production" &&

      (
        !ip ||
        !isIP(ip)
      )
    ) {
      throw new Blocked(
        "Checkout unavailable.",
        503
      );
    }

    const db = database();

    const id = fingerprint(
      JSON.stringify([
        "public",
        release,
        ticket
      ])
    );

    const digest = fingerprint(
      JSON.stringify([
        name.trim(),

        email,

        lines,

        ...(
          choice === undefined
            ? []
            : [choice]
        )
      ])
    );

    const result =
      await db.runTransaction(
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

          const ids =
            pub?.productIds;

          if (
            !safeId(owner) ||

            !safeId(project) ||

            pub?.enabled !== true ||

            typeof pub.title !== "string" ||

            !pub.title.trim() ||

            pub.title.length > 160 ||

            !Array.isArray(ids) ||

            ids.length > 100 ||

            !ids.every(safeId) ||

            new Set(ids).size !== ids.length
          ) {
            throw new AccessDenied();
          }

          const { root } =
            await orderAccess(
              db,
              tx,
              owner,
              owner,
              project
            );

          if (
            (
              await tx.get(root)
            ).get("activeReviewId") !==
              release
          ) {
            throw new AccessDenied();
          }

          const order = root
            .collection("orders")
            .doc(id);

          const detail = order
            .collection("_private")
            .doc("checkout");

          const previous =
            await tx.get(detail);

          if (previous.exists) {
            if (
              previous.get("digest") !==
              digest
            ) {
              throw new Blocked(
                "Order reference already used.",
                409
              );
            }

            return {
              kind: "saved" as const
            };
          }

          if (
            lines.some(
              l => !ids.includes(l.id)
            )
          ) {
            throw new AccessDenied();
          }

          const limit = root
            .collection("_checkoutLimits")
            .doc(
              fingerprint(ip || "local")
            );

          const counter =
            await tx.get(limit);

          const minute = Math.floor(
            Date.now() / 60000
          );

          const count =
            counter.get("minute") === minute
              ? counter.get("count")
              : 0;

          if (count >= 5) {
            throw new Blocked(
              "Wait one minute before retrying.",
              429
            );
          }

          const docs = await tx.getAll(
            ...lines.map(
              l =>
                root
                  .collection("catalogue")
                  .doc(l.id)
            )
          );

          const now =
            FieldValue.serverTimestamp();

          let totalMinor = 0;

          let tracked = false;

          const entries = docs.map(
            (doc, i) => {
              const p = doc.data();

              const l = lines[i];

              if (
                !p ||

                p.priceMinor !==
                  l.priceMinor ||

                p.currency !== currency ||

                p.name !== l.name ||

                p.sku !== l.sku
              ) {
                throw new Blocked(
                  "Product changed. Reload the catalogue.",
                  409
                );
              }

              try {
                quantity(
                  l.quantity,
                  p.limits
                );

                if (
                  l.quantity >
                  availability(
                    p.stock,
                    p.limits
                  ).maxOrder
                ) {
                  throw Error();
                }
              } catch {
                throw new Blocked(
                  "Quantity or stock changed. Reload the catalogue.",
                  409
                );
              }

              if (p.stock !== undefined) {
                tracked = true;
              }

              totalMinor +=
                p.priceMinor *
                l.quantity;

              if (
                !Number.isSafeInteger(
                  totalMinor
                )
              ) {
                throw new Blocked(
                  "Order too large."
                );
              }

              return {
                orderId:
                  id,

                productId:
                  doc.id,

                quantity:
                  l.quantity,

                unitMinor:
                  p.priceMinor,

                createdAt:
                  now
              };
            }
          );

          if (
            tracked &&
            (
              await tx.get(
                db.doc(
                  "settings/coreEngines"
                )
              )
            ).get(
              "inventorySettlement"
            ) !== true
          ) {
            throw new Blocked(
              "Stock checkout is awaiting activation.",
              409
            );
          }

          const config = await tx.get(
            root
              .collection("_system")
              .doc("fulfilment-v1")
          );

          let fulfilment;

          try {
            fulfilment = quote(
              config.get("settings") ??
                empty,

              config.get("version") ??
                "",

              choice,

              currency,

              lines
            );
          } catch {
            throw new Blocked(
              "Check delivery details or refresh for current rates.",
              409
            );
          }

          totalMinor +=
            fulfilment.minor;

          if (
            !Number.isSafeInteger(
              totalMinor
            )
          ) {
            throw new Blocked(
              "Order too large."
            );
          }

          const binding = fingerprint(
            JSON.stringify([
              id,
              digest,
              totalMinor,
              fulfilment,
              tracked
            ])
          );

          if (action === "send") {
            const delivery =
              await issuePurchase(
                db,
                tx,
                id,
                binding,
                email,
                ip || "local"
              );

            return {
              kind: "send" as const,
              delivery
            };
          }

          const proof =
            await checkPurchase(
              db,
              tx,
              id,
              binding,
              code
            );

          if (!proof) {
            return {
              kind: "invalid" as const
            };
          }

          if (
            tracked &&
            await reservation(
              db,
              tx,
              order,
              "hold",
              lines
            ) !== "held"
          ) {
            throw new Blocked(
              "Stock hold unavailable.",
              409
            );
          }

          tx.delete(proof);

          tx.set(limit, {
            minute,
            count: count + 1
          });

          tx.create(order, {
            customerKey:
              "guest_" + id,

            totalMinor,

            deliveryMinor:
              fulfilment.minor,

            currency,

            createdAt:
              now
          });

          tx.create(detail, {
            name:
              name.trim(),

            email,

            fulfilment,

            receiptLines:
              lines,

            digest,

            release,

            status:
              "requested",

            paymentStatus:
              "unpaid",

            emailVerifiedAt:
              now,

            stockReserved:
              tracked,

            createdAt:
              now
          });

          entries.forEach(
            (entry, i) =>
              tx.create(
                root
                  .collection("orderItems")
                  .doc(id + "_" + i),

                entry
              )
          );

          tx.create(
            root
              .collection("auditEvents")
              .doc("order_" + id),

            {
              actor:
                "guest",

              action:
                "public_order_requested",

              target:
                "orders/" + id,

              createdAt:
                now
            }
          );

          return {
            kind: "saved" as const
          };
        }
      );

    if (result.kind === "invalid") {
      return reply(
        {
          message:
            "Incorrect or expired code. Request a new code if needed."
        },
        422
      );
    }

    if (result.kind === "send") {
      await deliverCode(
        email,
        result.delivery.code,
        result.delivery.key
      );

      return reply({
        sent: true
      });
    }

    return reply({ id });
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
            "Store or product unavailable."
        },
        403
      );
    }

    return reply(
      {
        message:
          "Result unknown. Retry the same request."
      },
      503
    );
  }
}
