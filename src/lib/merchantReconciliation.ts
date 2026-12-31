import {
  randomBytes as courierToken,
  createHash as tokenHash
} from "node:crypto";

import {
  recipients
} from "@/lib/fulfilment";

import {
  safeId
} from "@/lib/projectFinance";

import {
  Blocked,
  fingerprint
} from "@/lib/uploadShield";

import {
  FieldValue
} from "firebase-admin/firestore";

import {
  database
} from "@/lib/store";

import {
  AccessDenied
} from "@/lib/productionAccess";

import {
  merchant
} from "./merchantProvider";

/* ==========================================
   STOCKAI-PRO
   MERCHANT PAYMENT RECONCILIATION
   ========================================== */

const reply = (
  body: object,
  status = 200
) =>
  Response.json(
    body,
    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );

/* ==========================================
   MERCHANT PAYSTACK COMMUNICATION
   ========================================== */

export async function paystack(
  key: string,
  path: string,
  payload?: object
) {
  const res = await fetch(
    "https://api.paystack.co/transaction/" +
    path,

    {
      method:
        payload ? "POST" : "GET",

      headers: {
        Authorization:
          "Bearer " + key,

        "Content-Type":
          "application/json"
      },

      body:
        payload
          ? JSON.stringify(payload)
          : undefined,

      redirect:
        "error",

      cache:
        "no-store",

      signal:
        AbortSignal.timeout(10000)
    }
  );

  const result = await res.json();

  if (
    !res.ok ||

    result.status !== true ||

    !result.data
  ) {
    throw new Blocked(
      "Check the transaction in Paystack before retrying.",
      502
    );
  }

  return result.data;
}

/* ==========================================
   VERIFY MERCHANT PAYMENT
   ========================================== */

export async function verify(
  code: string,
  key: string,
  reference: string
) {
  if (
    !/^shop-[0-9a-f]{32}$/.test(reference)
  ) {
    throw new AccessDenied();
  }

  const db = database();

  const ref = db.doc(
    "shopPaymentReferences/" +
    reference
  );

  const record = await ref.get();

  /* VERIFY MERCHANT PAYMENT OWNERSHIP */

  if (
    !record.exists ||

    record.get("code") !== code ||

    record.get("keyId") !== fingerprint(key)
  ) {
    throw new AccessDenied();
  }

  /* RETRIEVE VERIFIED PROVIDER TRANSACTION */

  const data = await paystack(
    key,

    "verify/" + reference
  );

  const mode =
    key.startsWith("sk_live_")
      ? "live"
      : "test";

  /* VERIFY PAYMENT AMOUNT AND CUSTOMER */

  if (
    data.reference !== reference ||

    data.domain !== mode ||

    record.get("mode") !== mode ||

    data.amount !== record.get("total") ||

    data.currency !== record.get("currency") ||

    data.customer?.email?.toLowerCase() !==
      record.get("email")
  ) {
    throw new Blocked(
      "Payment details do not match. Check Paystack.",
      409
    );
  }

  /* REQUIRE SUCCESSFUL PAYMENT */

  if (data.status !== "success") {
    return reply(
      {
        message:
          "Payment not verified. Check Paystack before fulfilment."
      },

      409
    );
  }

  /* ========================================
     ATOMIC PAYMENT RECONCILIATION
     ======================================== */

  await db.runTransaction(
    async (tx) => {
      const entry = await tx.get(ref);

      const {
        owner,
        project,
        id
      } = entry.data() ?? {};

      /* VERIFY ORIGINAL MERCHANT CONNECTION */

      if (
        !safeId(owner) ||

        !safeId(project) ||

        !safeId(id) ||

        fingerprint(
          JSON.stringify([
            owner,
            project
          ])
        ) !== code ||

        entry.get("code") !== code ||

        entry.get("keyId") !==
          fingerprint(key) ||

        entry.get("total") !==
          data.amount ||

        entry.get("currency") !==
          data.currency ||

        entry.get("email") !==
          record.get("email")
      ) {
        throw new AccessDenied();
      }

      /* IDENTIFY MERCHANT PRODUCTION WEBSITE */

      const root = db.doc(
        "tenants/" +
        owner +
        "/projects/" +
        project +
        "/environments/live-production"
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

      /* VERIFY ORIGINAL ORDER */

      if (
        detail.get("paymentReference") !==
          reference ||

        detail.get("email")?.toLowerCase() !==
          entry.get("email") ||

        header.get("totalMinor") !==
          data.amount ||

        header.get("currency") !==
          data.currency
      ) {
        throw new Blocked(
          "Order changed. Review payment manually.",
          409
        );
      }

      /* PREVENT DUPLICATE PROCESSING */

      if (entry.get("verified")) {
        return;
      }

      const now =
        FieldValue.serverTimestamp();

      /* ====================================
         DETERMINE FINAL PAYMENT STATUS
         ==================================== */

      const paymentStatus =
        mode === "test"
          ? "test_verified"
          : detail.get("status") === "cancelled"
            ? "paid_after_cancellation"
            : "paid";

      /* ====================================
         PREPARE ORDER NOTIFICATIONS
         ==================================== */

      const shipping =
        detail.get("fulfilment");

      if (shipping) {
        for (
          const role of recipients(
            paymentStatus,
            shipping.method
          )
        ) {
          const job = db
            .collection("shopMail")
            .doc();

          /* COURIER ACKNOWLEDGEMENT TOKEN */

          const token =
            role === "courier"
              ? courierToken(32).toString("hex")
              : "";

          /* CREATE EMAIL DISPATCH REQUEST */

          tx.create(
            job,

            {
              owner,

              path:
                info.path,

              role,

              reference,

              token,

              due:
                Date.now(),

              attempts:
                0
            }
          );

          /* ==================================
             CREATE COURIER CONFIRMATION RECORD
             ================================== */

          if (token) {
            tx.create(
              db
                .collection(
                  "shopAcknowledgements"
                )
                .doc(
                  tokenHash("sha256")
                    .update(token)
                    .digest("hex")
                ),

              {
                path:
                  info.path,

                reference,

                expires:
                  Date.now() +
                  7 * 86400000
              }
            );

            tx.update(
              info,

              {
                courierStatus:
                  "Awaiting courier confirmation"
              }
            );
          }
        }
      }

      /* ====================================
         UPDATE CUSTOMER ORDER PAYMENT
         ==================================== */

      tx.update(
        info,

        {
          paymentStatus,

          paymentVerifiedAt:
            now,

          paymentReview:
            false
        }
      );

      /* ====================================
         COMPLETE PAYMENT RECONCILIATION
         ==================================== */

      tx.update(
        ref,

        {
          verified:
            true,

          manualReview:
            false,

          reconcileAt:
            FieldValue.delete(),

          verifiedAt:
            now
        }
      );

      /* PAYMENT AUDIT HISTORY */

      tx.create(
        root
          .collection("auditEvents")
          .doc(),

        {
          actor:
            "paystack",

          target:
            "orders/" + id,

          action:
            "shop_payment_verified",

          reference,

          paymentStatus,

          createdAt:
            now
        }
      );
    }
  );

  return reply({
    message:
      mode === "test"
        ? "Test verified. No money received."
        : "Payment verified. Refresh order details."
  });
}

/* ==========================================
   AUTOMATED OUTSTANDING PAYMENT RECOVERY
   ========================================== */

export async function reconcile() {
  const db = database();

  const queue = await db
    .collection("shopPaymentReferences")
    .where(
      "reconcileAt",
      "<=",
      Date.now()
    )
    .limit(10)
    .get();

  await Promise.all(
    queue.docs.map(
      async (row) => {
        const task = await db.runTransaction(
          async (tx) => {
            const d = (
              await tx.get(row.ref)
            ).data();

            if (
              !d ||
              !(d.reconcileAt <= Date.now())
            ) {
              return;
            }

            /* REMOVE ALREADY VERIFIED PAYMENTS */

            if (d.verified) {
              tx.update(
                row.ref,

                {
                  reconcileAt:
                    FieldValue.delete()
                }
              );

              return;
            }

            /* ==================================
               FLAG UNRESOLVED PAYMENTS FOR REVIEW
               ================================== */

            if (
              Date.now() - d.started >=
              86400000
            ) {
              if (
                safeId(d.owner) &&

                safeId(d.project) &&

                safeId(d.id) &&

                fingerprint(
                  JSON.stringify([
                    d.owner,
                    d.project
                  ])
                ) === d.code
              ) {
                const info = db.doc(
                  "tenants/" +

                  d.owner +

                  "/projects/" +

                  d.project +

                  "/environments/live-production/orders/" +

                  d.id +

                  "/_private/checkout"
                );

                const order =
                  await tx.get(info);

                if (
                  order.get("paymentReference") ===
                    row.id &&

                  order.get("paymentStatus") ===
                    "pending"
                ) {
                  tx.update(
                    info,

                    {
                      paymentReview:
                        true
                    }
                  );
                }
              }

              tx.update(
                row.ref,

                {
                  reconcileAt:
                    FieldValue.delete(),

                  manualReview:
                    true
                }
              );

              return;
            }

            /* ==================================
               SCHEDULE NEXT VERIFICATION ATTEMPT
               ================================== */

            const attempt =
              (d.attempt ?? 0) + 1;

            tx.update(
              row.ref,

              {
                attempt,

                reconcileAt:
                  Date.now() +
                  Math.min(
                    3600000,

                    60000 * 2 ** attempt
                  )
              }
            );

            return d;
          }
        );

        /* ====================================
           VERIFY OUTSTANDING PAYMENT
           ==================================== */

        if (task) {
          try {
            await verify(
              task.code,

              await merchant(task.code),

              row.id
            );
          } catch {
            /*
             * Retry on the next scheduled check.
             * No order state is inferred from
             * network errors.
             */
          }
        }
      }
    )
  );

  return queue.size;
}
