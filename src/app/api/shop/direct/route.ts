import { randomUUID } from "node:crypto";

import {
  FieldValue
} from "firebase-admin/firestore";

import {
  database
} from "@/lib/store";

import {
  identity
} from "@/lib/identity";

import {
  safeId
} from "@/lib/projectFinance";

import {
  orderAccess,
  AccessDenied
} from "@/lib/productionAccess";

import {
  Blocked,
  fingerprint,
  readJson
} from "@/lib/uploadShield";

/* ==========================================
   STOCKAI-PRO DIRECT MERCHANT CHECKOUT
   ========================================== */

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

function checkedUrl(url: unknown) {
  if (
    typeof url !== "string" ||
    !/^https:\/\/checkout\.paystack\.com\/[A-Za-z0-9_-]+$/.test(
      url
    )
  ) {
    throw new Blocked(
      "Checkout unavailable. Contact the seller with your order number.",
      502
    );
  }

  return url;
}

export async function POST(req: Request) {
  try {
    const {
      action,
      project,
      release,
      ticket,
      version
    } = await readJson(req, 2048);

    const db = database();

    /* ======================================
       MERCHANT CHECKOUT PREFERENCES
       ====================================== */

    if (
      [
        "enable",
        "disable",
        "status"
      ].includes(action)
    ) {
      const user = await identity(req);

      if (
        user?.role !== "customer" ||
        !safeId(project)
      ) {
        throw new AccessDenied();
      }

      const owner = user.uid;

      const code = fingerprint(
        JSON.stringify([owner, project])
      );

      const ref = db.doc(
        "shopMerchantConnections/" + code
      );

      const enabled =
        await db.runTransaction(
          async tx => {
            const {
              root
            } = await orderAccess(
              db,
              tx,
              owner,
              owner,
              project
            );

            const row = await tx.get(ref);

            if (
              !row.exists ||
              row.get("owner") !== owner ||
              row.get("project") !== project ||
              !version ||
              row.get("version") !== version
            ) {
              throw new Blocked(
                "Refresh the Paystack connection first.",
                409
              );
            }

            if (action === "status") {
              return row.get("direct") === true;
            }

            const key =
              process.env["SHOP_PAYSTACK_" + code];

            if (
              action === "enable" &&
              (
                !key?.startsWith("sk_live_") ||
                key === process.env.PAYSTACK_SECRET_KEY ||
                row.get("enabled") !== true ||
                row.get("keyId") !== fingerprint(key)
              )
            ) {
              throw new Blocked(
                "Activate your live merchant connection first.",
                409
              );
            }

            const now =
              FieldValue.serverTimestamp();

            tx.update(ref, {
              direct: action === "enable",

              version: randomUUID(),

              updatedAt: now
            });

            tx.create(
              root.collection("auditEvents").doc(),

              {
                actor: owner,

                action:
                  "direct_checkout_" + action,

                target: ref.path,

                createdAt: now
              }
            );
          }
        );

      return reply({
        enabled:
          enabled ?? (action === "enable")
      });
    }

    /* ======================================
       PUBLIC CHECKOUT REQUEST VALIDATION
       ====================================== */

    if (
      typeof release !== "string" ||
      !/^[a-f0-9]{64}$/.test(release) ||
      !["available", "pay"].includes(action)
    ) {
      throw new AccessDenied();
    }

    if (
      action === "pay" &&
      (
        typeof ticket !== "string" ||

        !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(
          ticket
        )
      )
    ) {
      throw new AccessDenied();
    }

    const reference =
      "shop-" +
      randomUUID().replaceAll("-", "");

    /* ======================================
       VERIFY LIVE SHOP AND MERCHANT
       ====================================== */

    const state = await db.runTransaction(
      async tx => {
        const plan = await tx.get(
          db.doc(
            "coreWebsiteConversionPlans/" +
            release
          )
        );

        const owner = plan.get("owner");

        const site = plan.get("project");

        const pub = plan.get("publicCatalogue");

        if (
          !safeId(owner) ||
          !safeId(site) ||
          pub?.enabled !== true ||
          !Array.isArray(pub.productIds)
        ) {
          throw new AccessDenied();
        }

        const {
          root
        } = await orderAccess(
          db,
          tx,
          owner,
          owner,
          site
        );

        const code = fingerprint(
          JSON.stringify([owner, site])
        );

        const connection = db.doc(
          "shopMerchantConnections/" + code
        );

        const [
          env,
          row
        ] = await tx.getAll(
          root,
          connection
        );

        const key =
          process.env["SHOP_PAYSTACK_" + code];

        if (
          env.get("activeReviewId") !== release ||
          !key ||
          !/^sk_live_[a-zA-Z0-9]+$/.test(key) ||
          key === process.env.PAYSTACK_SECRET_KEY ||
          row.get("enabled") !== true ||
          row.get("direct") !== true ||
          row.get("owner") !== owner ||
          row.get("project") !== site ||
          row.get("keyId") !== fingerprint(key)
        ) {
          return {
            kind: "off" as const
          };
        }

        if (action === "available") {
          return {
            kind: "ready" as const
          };
        }

        /* ==================================
           VERIFY ORIGINAL CUSTOMER ORDER
           ================================== */

        const id = fingerprint(
          JSON.stringify([
            "public",
            release,
            ticket
          ])
        );

        const order = root
          .collection("orders")
          .doc(id);

        const info = order
          .collection("_private")
          .doc("checkout");

        const [
          header,
          detail
        ] = await tx.getAll(
          order,
          info
        );

        const total =
          header.get("totalMinor");

        const email = detail
          .get("email")
          ?.toLowerCase();

        if (
          header.get("customerKey") !==
            "guest_" + id ||

          detail.get("release") !== release ||

          !email ||

          header.get("currency") !== "ZAR" ||

          !Number.isSafeInteger(total) ||

          total <= 0 ||

          detail.get("status") !== "requested"
        ) {
          throw new AccessDenied();
        }

        /* ==================================
           PREVENT DUPLICATE PAYMENTS
           ================================== */

        const prior =
          detail.get("paymentReference");

        if (prior) {
          if (
            !/^shop-[a-f0-9]{32}$/.test(prior)
          ) {
            throw new AccessDenied();
          }

          const bill = await tx.get(
            db.doc(
              "shopPaymentReferences/" +
              prior
            )
          );

          if (
            bill.get("code") !== code ||
            bill.get("id") !== id ||
            bill.get("total") !== total ||
            bill.get("currency") !== "ZAR" ||
            bill.get("email") !== email ||
            bill.get("keyId") !== fingerprint(key) ||
            bill.get("direct") !== true
          ) {
            throw new AccessDenied();
          }

          if (bill.get("verified")) {
            return {
              kind: "paid" as const
            };
          }

          if (
            detail.get("paymentStatus") !==
              "pending" ||

            Date.now() -
              bill.get("started") >
              900000
          ) {
            throw new Blocked(
              "Contact the seller to check this payment.",
              409
            );
          }

          return {
            kind: "reuse" as const,

            url: checkedUrl(
              bill.get("url")
            )
          };
        }

        /* ==================================
           CHECK ORDER AGE
           ================================== */

        const created =
          header.get("createdAt")
            ?.toMillis();

        if (
          !Number.isSafeInteger(created) ||

          created > Date.now() ||

          Date.now() - created > 900000 ||

          detail.get("paymentStatus") !==
            "unpaid"
        ) {
          throw new AccessDenied();
        }

        /* ==================================
           RECHECK PUBLIC PRODUCT PRICES
           ================================== */

        const items = await tx.get(
          root
            .collection("orderItems")
            .where("orderId", "==", id)
            .limit(26)
        );

        if (
          !items.size ||
          items.size > 25
        ) {
          throw new AccessDenied();
        }

        const products = await tx.getAll(
          ...items.docs.map(item => {
            const product =
              item.get("productId");

            if (
              !safeId(product) ||
              !pub.productIds.includes(product)
            ) {
              throw new AccessDenied();
            }

            return root
              .collection("catalogue")
              .doc(product);
          })
        );

        let sum = 0;

        items.docs.forEach(
          (item, i) => {
            const q =
              item.get("quantity");

            const unit =
              item.get("unitMinor");

            if (
              !Number.isSafeInteger(q) ||

              q < 1 ||

              q > 9999 ||

              !Number.isSafeInteger(unit) ||

              unit < 0 ||

              products[i].get("currency") !==
                "ZAR" ||

              products[i].get("priceMinor") !==
                unit
            ) {
              throw new Blocked(
                "Product details changed. Contact the seller.",
                409
              );
            }

            sum += q * unit;
          }
        );

        if (sum !== total) {
          throw new AccessDenied();
        }

        /* ==================================
           RESERVE UNIQUE PAYMENT REFERENCE
           ================================== */

        const ref = db.doc(
          "shopPaymentReferences/" +
          reference
        );

        tx.create(ref, {
          owner,

          project: site,

          id,

          code,

          mode: "live",

          direct: true,

          keyId: fingerprint(key),

          started: Date.now(),

          email,

          total,

          currency: "ZAR",

          createdAt:
            FieldValue.serverTimestamp()
        });

        tx.update(info, {
          paymentReference: reference,

          paymentStatus: "pending"
        });

        return {
          kind: "new" as const,

          ref,

          key,

          total,

          email,

          info,

          connection,

          version: row.get("version")
        };
      }
    );

    /* ======================================
       RETURN EXISTING PAYMENT INFORMATION
       ====================================== */

    if (state.kind === "off") {
      return reply({
        available: false
      });
    }

    if (state.kind === "ready") {
      return reply({
        available: true
      });
    }

    if (state.kind === "paid") {
      return reply({
        paid: true
      });
    }

    if (state.kind === "reuse") {
      return reply({
        url: state.url
      });
    }

    /* ======================================
       INITIALISE MERCHANT PAYSTACK CHECKOUT
       ====================================== */

    const res = await fetch(
      "https://api.paystack.co/transaction/initialize",

      {
        method: "POST",

        cache: "no-store",

        redirect: "error",

        signal:
          AbortSignal.timeout(10000),

        headers: {
          Authorization:
            "Bearer " + state.key,

          "Content-Type":
            "application/json"
        },

        body: JSON.stringify({
          reference,

          amount: state.total,

          email: state.email,

          currency: "ZAR"
        })
      }
    );

    const result =
      await res.json();

    if (
      !res.ok ||
      result.status !== true ||
      result.data?.reference !== reference
    ) {
      throw Error();
    }

    const url = checkedUrl(
      result.data.authorization_url
    );

    /* ======================================
       VERIFY MERCHANT SETTINGS AGAIN
       ====================================== */

    await db.runTransaction(async tx => {
      const [
        row,
        info
      ] = await tx.getAll(
        state.connection,
        state.info
      );

      if (
        row.get("version") !==
          state.version ||

        info.get("status") !==
          "requested" ||

        info.get("paymentStatus") !==
          "pending" ||

        info.get("paymentReference") !==
          reference
      ) {
        throw new AccessDenied();
      }

      tx.update(
        state.ref,

        {
          url
        }
      );
    });

    return reply({
      url
    });

  } catch (e) {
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
          "Checkout unavailable. Check the order with the seller."
      },

      e instanceof AccessDenied
        ? 403
        : 503
    );
  }
}
