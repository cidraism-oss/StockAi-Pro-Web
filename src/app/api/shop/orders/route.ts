import {
  quote,
  empty
} from "@/lib/fulfilment";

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

/* ==========================================
   STOCKAI-PRO
   PUBLIC WEBSITE ORDER SUBMISSION
   ========================================== */

function reply(
  data: object,
  status = 200
) {
  return Response.json(
    data,
    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );
}

/* ==========================================
   PUBLIC ORDER PROCESSING
   ========================================== */

export async function POST(req: Request) {
  try {
    const {
      release,
      ticket,
      name,
      email,
      items,
      choice,
      confirm
    } = await readJson(
      req,
      32768
    );

    /* ======================================
       VALIDATE ORDER REQUEST
       ====================================== */

    if (
      typeof release !== "string" ||

      !/^[a-f0-9]{64}$/.test(release) ||

      typeof ticket !== "string" ||

      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
        ticket
      ) ||

      confirm !== true ||

      !Array.isArray(items) ||

      !items.length ||

      items.length > 25
    ) {
      throw new Blocked(
        "Check the cart and confirm the order."
      );
    }

    /* ======================================
       VALIDATE CUSTOMER CONTACT DETAILS
       ====================================== */

    if (
      typeof name !== "string" ||

      !name.trim() ||

      name.length > 100 ||

      /[\x00-\x1f\x7f]/.test(name) ||

      typeof email !== "string" ||

      email.length > 254 ||

      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
        email
      ) ||

      /[\x00-\x1f\x7f]/.test(email)
    ) {
      throw new Blocked(
        "Enter your name and a valid email address."
      );
    }

    /* ======================================
       VALIDATE SHOPPING CART CONTENTS
       ====================================== */

    const lines = items.map(
      (item) => {
        if (
          !safeId(item?.id) ||

          !Number.isSafeInteger(item.quantity) ||

          item.quantity < 1 ||

          item.quantity > 9999 ||

          !Number.isSafeInteger(item.priceMinor) ||

          item.priceMinor < 0 ||

          typeof item.currency !== "string" ||

          !/^[A-Z]{3}$/.test(item.currency) ||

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

    /* PREVENT DUPLICATES AND MIXED CURRENCIES */

    if (
      new Set(
        lines.map((l) => l.id)
      ).size !== lines.length ||

      lines.some(
        (l) => l.currency !== currency
      )
    ) {
      throw new Blocked(
        "Use one line per product and one currency."
      );
    }

    /* ======================================
       IDENTIFY REQUEST SOURCE
       ====================================== */

    const ip = req.headers
      .get("x-vercel-forwarded-for")
      ?.split(",")[0]
      .trim();

    if (
      process.env.NODE_ENV === "production" &&
      (
        !ip ||
        !isIP(ip)
      )
    ) {
      throw new Blocked(
        "Checkout is unavailable.",
        503
      );
    }

    /* ======================================
       CREATE UNIQUE ORDER IDENTIFIERS
       ====================================== */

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

    /* ======================================
       ATOMIC ORDER TRANSACTION
       ====================================== */

    const result = await db.runTransaction(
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

        const ids =
          pub?.productIds;

        /* VERIFY PUBLIC CATALOGUE */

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

        /* VERIFY WEBSITE AND CART ACCESS */

        const {
          root
        } = await orderAccess(
          db,
          tx,
          owner,
          owner,
          project
        );

        if (
          (await tx.get(root))
            .get("activeReviewId") !== release
        ) {
          throw new AccessDenied();
        }

        /* ==================================
           ORDER AND PRIVATE CONTACT RECORDS
           ================================== */

        const order = root
          .collection("orders")
          .doc(id);

        const detail = order
          .collection("_private")
          .doc("checkout");

        const previous =
          await tx.get(detail);

        /* PREVENT REPEATED SUBMISSIONS */

        if (previous.exists) {
          if (
            previous.get("digest") !== digest
          ) {
            throw new Blocked(
              "This order reference has already been used.",
              409
            );
          }

          return {
            id
          };
        }

        /* PREVENT PRIVATE PRODUCT ORDERS */

        if (
          lines.some(
            (l) => !ids.includes(l.id)
          )
        ) {
          throw new AccessDenied();
        }

        /* ==================================
           ORDER SUBMISSION RATE LIMIT
           ================================== */

        const limit = root
          .collection("_checkoutLimits")
          .doc(
            fingerprint(ip || "local")
          );

        const counter =
          await tx.get(limit);

        const minute =
          Math.floor(Date.now() / 60000);

        const count =
          counter.get("minute") === minute
            ? counter.get("count")
            : 0;

        if (count >= 5) {
          throw new Blocked(
            "Please wait one minute before retrying.",
            429
          );
        }

        /* ==================================
           VERIFY AUTHORITATIVE PRODUCT DATA
           ================================== */

        const products = await tx.getAll(
          ...lines.map(
            (l) =>
              root
                .collection("catalogue")
                .doc(l.id)
          )
        );

        const now =
          FieldValue.serverTimestamp();

        let totalMinor = 0;

        const entries = products.map(
          (doc, i) => {
            const p = doc.data();

            const l = lines[i];

            if (
              !p ||

              p.priceMinor !== l.priceMinor ||

              p.currency !== currency ||

              p.name !== l.name ||

              p.sku !== l.sku
            ) {
              throw new Blocked(
                "A product changed. Reload and review your cart.",
                409
              );
            }

            totalMinor +=
              p.priceMinor * l.quantity;

            if (
              !Number.isSafeInteger(totalMinor)
            ) {
              throw new Blocked(
                "Order total too large."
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

        /* ==================================
           VERIFY DELIVERY SETTINGS AND COSTS
           ================================== */

        const config = await tx.get(
          root
            .collection("_system")
            .doc("fulfilment-v1")
        );

        let fulfilment;

        try {
          fulfilment = quote(
            config.get("settings") ?? empty,

            config.get("version") ?? "",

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

        totalMinor += fulfilment.minor;

        if (!Number.isSafeInteger(totalMinor)) {
          throw new Blocked(
            "Order too large."
          );
        }

        /* ==================================
           UPDATE SUBMISSION COUNTER
           ================================== */

        tx.set(
          limit,
          {
            minute,

            count:
              count + 1
          }
        );

        /* ==================================
           CREATE ORDER HEADER
           ================================== */

        tx.create(
          order,
          {
            customerKey:
              "guest_" + id,

            totalMinor,

            deliveryMinor:
              fulfilment.minor,

            currency,

            createdAt:
              now
          }
        );

        /* ==================================
           SAVE PRIVATE CUSTOMER DETAILS
           ================================== */

        tx.create(
          detail,
          {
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

            createdAt:
              now
          }
        );

        /* ==================================
           SAVE ORDER LINE ITEMS
           ================================== */

        entries.forEach(
          (entry, i) =>
            tx.create(
              root
                .collection("orderItems")
                .doc(id + "_" + i),

              entry
            )
        );

        /* ==================================
           RECORD ORDER AUDIT EVENT
           ================================== */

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
          id
        };
      }
    );

    return reply(result);
  } catch (e) {
    if (e instanceof Blocked) {
      return reply(
        {
          message:
            e.message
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
          "Could not confirm the result. Retry this same order."
      },
      503
    );
  }
}
