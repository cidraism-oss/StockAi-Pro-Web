import {
  randomBytes,
  createHash
} from "node:crypto";

import { recipients } from "@/lib/fulfilment";
import { safeId } from "@/lib/projectFinance";
import { Blocked, fingerprint } from "@/lib/uploadShield";
import { FieldValue } from "firebase-admin/firestore";
import { database } from "@/lib/store";
import { AccessDenied } from "@/lib/productionAccess";
import { merchant } from "./merchantProvider";
import { settleStock } from "./paymentStock";

const reply = (
  message: string,
  status = 200
) =>
  Response.json(
    { message },
    {
      status,
      headers: {
        "Cache-Control": "private, no-store"
      }
    }
  );

export async function paystack(
  key: string,
  path: string,
  payload?: object
) {
  const res = await fetch(
    "https://api.paystack.co/transaction/" + path,
    {
      method: payload ? "POST" : "GET",

      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json"
      },

      body: payload
        ? JSON.stringify(payload)
        : undefined,

      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10000)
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

export async function verify(
  code: string,
  key: string,
  reference: string
) {
  if (!/^shop-[0-9a-f]{32}$/.test(reference)) {
    throw new AccessDenied();
  }

  const db = database();

  const ref = db.doc(
    "shopPaymentReferences/" + reference
  );

  const record = await ref.get();

  if (
    !record.exists ||
    record.get("code") !== code ||
    record.get("keyId") !== fingerprint(key)
  ) {
    throw new AccessDenied();
  }

  const data = await paystack(
    key,
    "verify/" + reference
  );

  const mode = key.startsWith("sk_live_")
    ? "live"
    : "test";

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

  if (data.status !== "success") {
    return reply(
      "Payment not verified. Check Paystack before fulfilment.",
      409
    );
  }

  const status = await db.runTransaction(
    async tx => {
      const entry = await tx.get(ref);

      const {
        owner,
        project,
        id
      } = entry.data() ?? {};

      if (
        !safeId(owner) ||
        !safeId(project) ||
        !safeId(id) ||
        fingerprint(
          JSON.stringify([owner, project])
        ) !== code ||
        entry.get("code") !== code ||
        entry.get("keyId") !== fingerprint(key) ||
        entry.get("mode") !== mode ||
        entry.get("total") !== data.amount ||
        entry.get("currency") !== data.currency ||
        entry.get("email") !== record.get("email")
      ) {
        throw new AccessDenied();
      }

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

      const [header, detail] =
        await tx.getAll(order, info);

      if (
        detail.get("paymentReference") !== reference ||
        detail.get("email")?.toLowerCase() !==
          entry.get("email") ||
        header.get("totalMinor") !== data.amount ||
        header.get("currency") !== data.currency
      ) {
        throw new Blocked(
          "Order changed. Review payment manually.",
          409
        );
      }

      if (entry.get("verified")) {
        return detail.get("paymentStatus");
      }

      const cancelled =
        detail.get("status") === "cancelled";

      const live =
        mode === "live" && !cancelled;

      const stock =
        detail.get("stockReserved") === true
          ? await settleStock(
              db,
              tx,
              header,
              detail,
              live
            )
          : "untracked";

      const paymentStatus =
        mode === "test"
          ? "test_verified"
          : cancelled
            ? "paid_after_cancellation"
            : stock === "sold" ||
              stock === "untracked"
              ? "paid"
              : "paid_stock_review";

      const review =
        paymentStatus === "paid_stock_review" ||
        paymentStatus === "paid_after_cancellation";

      const now =
        FieldValue.serverTimestamp();

      const shipping =
        detail.get("fulfilment");

      if (shipping && paymentStatus === "paid") {
        for (
          const role of recipients(
            paymentStatus,
            shipping.method
          )
        ) {
          const token =
            role === "courier"
              ? randomBytes(32).toString("hex")
              : "";

          tx.create(
            db.collection("shopMail").doc(),
            {
              owner,
              path: info.path,
              role,
              reference,
              token,
              due: Date.now(),
              attempts: 0
            }
          );

          if (token) {
            tx.create(
              db
                .collection("shopAcknowledgements")
                .doc(
                  createHash("sha256")
                    .update(token)
                    .digest("hex")
                ),

              {
                path: info.path,
                reference,

                expires:
                  Date.now() + 7 * 86400000
              }
            );

            tx.update(info, {
              courierStatus:
                "Awaiting courier confirmation"
            });
          }
        }
      }

      tx.update(info, {
        paymentStatus,

        paymentVerifiedAt: now,

        paymentReview: review,

        stockSettlement: stock
      });

      tx.update(ref, {
        verified: true,

        manualReview: review,

        reconcileAt: FieldValue.delete(),

        verifiedAt: now
      });

      tx.create(
        root.collection("auditEvents").doc(),

        {
          actor: "paystack",

          target: "orders/" + id,

          action: "shop_payment_verified",

          reference,

          paymentStatus,

          stock,

          createdAt: now
        }
      );

      return paymentStatus;
    }
  );

  return reply(
    status === "test_verified"
      ? "Test verified. No money received."
      : status === "paid"
        ? "Payment verified. Refresh order details."
        : "Payment received. Manual review required before fulfilment."
  );
}

export async function reconcile() {
  const db = database();

  const queue = await db
    .collection("shopPaymentReferences")
    .where("reconcileAt", "<=", Date.now())
    .limit(10)
    .get();

  await Promise.all(
    queue.docs.map(async row => {
      const task =
        await db.runTransaction(async tx => {
          const d = (
            await tx.get(row.ref)
          ).data();

          if (
            !d ||
            !(d.reconcileAt <= Date.now())
          ) {
            return;
          }

          if (d.verified) {
            tx.update(row.ref, {
              reconcileAt: FieldValue.delete()
            });

            return;
          }

          if (
            Date.now() - d.started >= 86400000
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

              const order = await tx.get(info);

              if (
                order.get("paymentReference") ===
                  row.id &&
                order.get("paymentStatus") ===
                  "pending"
              ) {
                tx.update(info, {
                  paymentReview: true
                });
              }
            }

            tx.update(row.ref, {
              reconcileAt: FieldValue.delete(),
              manualReview: true
            });

            return;
          }

          const attempt =
            (d.attempt ?? 0) + 1;

          tx.update(row.ref, {
            attempt,

            reconcileAt:
              Date.now() +
              Math.min(
                3600000,
                60000 * 2 ** attempt
              )
          });

          return d;
        });

      if (task) {
        try {
          await verify(
            task.code,
            await merchant(task.code),
            row.id
          );
        } catch {
          // The scheduled retry remains recorded.
        }
      }
    })
  );

  return queue.size;
}
