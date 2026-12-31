import {
  lookup,
  callback
} from "@/lib/merchantProvider";

import {
  verify
} from "@/lib/merchantReconciliation";

import {
  matches
} from "@/lib/fulfilment";

import {
  randomUUID
} from "node:crypto";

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
   STOCKAI-PRO
   DIRECT MERCHANT SHOP CHECKOUT
   ========================================== */

const reply = (
  data: object,
  status = 200
) =>
  Response.json(data, {
    status,

    headers: {
      "Cache-Control":
        "private, no-store"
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
      version,
      reference: returned
    } = await readJson(
      req,
      2048
    );

    const db = database();

    /* ======================================
       SHOPPER PAYMENT RETURN VERIFICATION
       ====================================== */

    if (action === "return") {
      if (
        typeof release !== "string" ||

        !/^[a-f0-9]{64}$/.test(release) ||

        typeof returned !== "string" ||

        !/^shop-[a-f0-9]{32}$/.test(returned)
      ) {
        throw new AccessDenied();
      }

      const ref = db.doc(
        "shopPaymentReferences/" +
        returned
      );

      const record = await db.runTransaction(
        async (tx) => {
          const d = (
            await tx.get(ref)
          ).data();

          if (
            !d ||

            d.release !== release ||

            d.mode !== "live" ||

            d.code !== fingerprint(
              JSON.stringify([
                d.owner,
                d.project
              ])
            )
          ) {
            throw new AccessDenied();
          }

          if (!d.verified) {
            if (
              Date.now() -
              (d.checkedAt ?? 0) <
              10000
            ) {
              return null;
            }

            tx.update(ref, {
              checkedAt:
                Date.now()
            });
          }

          return d;
        }
      );

      if (!record) {
        return reply({
          paid: false
        });
      }

      if (!record.verified) {
        const key = await lookup(
          record.code
        );

        if (
          !key ||

          !(
            await verify(
              record.code,
              key,
              returned
            )
          ).ok
        ) {
          return reply({
            paid: false
          });
        }
      }

      const info = await db
        .doc(
          "tenants/" +

          record.owner +

          "/projects/" +

          record.project +

          "/environments/live-production/orders/" +

          record.id +

          "/_private/checkout"
        )
        .get();

      return reply({
        paid:
          info.get("paymentStatus") ===
            "paid" &&

          info.get("paymentReference") ===
            returned &&

          info.get("status") !==
            "cancelled"
      });
    }

    /* ======================================
       MERCHANT DIRECT CHECKOUT SETTINGS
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
        JSON.stringify([
          owner,
          project
        ])
      );

      const ref = db.doc(
        "shopMerchantConnections/" + code
      );

      const enabled = await db.runTransaction(
        async (tx) => {
          const { root } = await orderAccess(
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

          const key = await lookup(
            code,
            tx
          );

          if (
            action === "enable" &&
            (
              !key?.startsWith("sk_live_") ||

              key ===
                process.env.PAYSTACK_SECRET_KEY ||

              row.get("enabled") !== true ||

              row.get("keyId") !==
                fingerprint(key)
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
            direct:
              action === "enable",

            version:
              randomUUID(),

            updatedAt:
              now
          });

          tx.create(
            root
              .collection("auditEvents")
              .doc(),

            {
              actor:
                owner,

              action:
                "direct_checkout_" + action,

              target:
                ref.path,

              createdAt:
                now
            }
          );
        }
      );

      return reply({
        enabled:
          enabled ?? action === "enable"
      });
    }

    /* ======================================
       PUBLIC CHECKOUT REQUEST VALIDATION
       ====================================== */

    if (
      typeof release !== "string" ||

      !/^[a-f0-9]{64}$/.test(release) ||

      ![
        "available",
        "pay"
      ].includes(action)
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
       PREPARE DIRECT PAYMENT
       ====================================== */

    const state = await db.runTransaction(
      async (tx) => {
        const plan = await tx.get(
          db.doc(
            "coreWebsiteConversionPlans/" +
            release
          )
        );

        const owner =
          plan.get("owner");

        const site =
          plan.get("project");

        const pub =
          plan.get("publicCatalogue");

        if (
          !safeId(owner) ||

          !safeId(site) ||

          pub?.enabled !== true ||

          !Array.isArray(pub.productIds)
        ) {
          throw new AccessDenied();
        }

        const { root } = await orderAccess(
          db,
          tx,
          owner,
          owner,
          site
        );

        const code = fingerprint(
          JSON.stringify([
            owner,
            site
          ])
        );

        const connection = db.doc(
          "shopMerchantConnections/" +
          code
        );

        const [
          env,
          row
        ] = await tx.getAll(
          root,
          connection
        );

        const key = await lookup(
          code,
          tx
        );

        /* VERIFY MERCHANT CHECKOUT ACTIVATION */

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

        /* IDENTIFY ORIGINAL SHOPPER ORDER */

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

        const email =
          detail.get("email")?.toLowerCase();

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
           REUSE EXISTING PAYMENT REQUEST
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

            bill.get("keyId") !==
              fingerprint(key) ||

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
           VERIFY ORDER AGE AND PAYMENT STATE
           ================================== */

        const created =
          header.get("createdAt")?.toMillis();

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
           RECHECK PUBLISHED PRODUCTS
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
          items.size > 25
        ) {
          throw new AccessDenied();
        }

        const products = await tx.getAll(
          ...items.docs.map(
            (item) => {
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
            }
          )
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

        /* VERIFY DELIVERY CHARGES */

        if (
          !matches(
            sum,
            header.get("deliveryMinor") ?? 0,
            total
          )
        ) {
          throw new AccessDenied();
        }

        /* ==================================
           CREATE MERCHANT PAYMENT RESERVATION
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

          release,

          reconcileAt:
            Date.now() + 120000,

          keyId:
            fingerprint(key),

          started:
            Date.now(),

          email,

          total,

          currency:
            "ZAR",

          createdAt:
            FieldValue.serverTimestamp()
        });

        tx.update(info, {
          paymentReference:
            reference,

          paymentStatus:
            "pending"
        });

        return {
          kind: "new" as const,

          ref,

          key,

          total,

          email,

          info,

          connection,

          version:
            row.get("version")
        };
      }
    );

    /* ======================================
       RETURN EXISTING PAYMENT STATUS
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

          callback_url:
            callback(release),

          amount:
            state.total,

          email:
            state.email,

          currency:
            "ZAR"
        })
      }
    );

    const result = await res.json();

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
       SAVE VERIFIED PAYMENT ADDRESS
       ====================================== */

    await db.runTransaction(
      async (tx) => {
        const [
          row,
          info
        ] = await tx.getAll(
          state.connection,
          state.info
        );

        if (
          row.get("version") !== state.version ||

          info.get("status") !== "requested" ||

          info.get("paymentStatus") !==
            "pending" ||

          info.get("paymentReference") !==
            reference
        ) {
          throw new AccessDenied();
        }

        tx.update(state.ref, {
          url
        });
      }
    );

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
