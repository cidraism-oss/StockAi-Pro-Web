import "server-only";

import type {
  Firestore,
  Transaction,
  DocumentSnapshot
} from "firebase-admin/firestore";

import { FieldValue } from "firebase-admin/firestore";
import { randomUUID } from "node:crypto";

import { cart } from "./productQuantity";
import { queue, reservation } from "./stockReservation";
import { Blocked, fingerprint } from "@/lib/uploadShield";
import { matches } from "./fulfilment";
import { safeId } from "@/lib/projectFinance";
import { AccessDenied, orderAccess } from "@/lib/productionAccess";
import { lookup, callback } from "./merchantProvider";

export function approvedUrl(value: unknown) {
  if (
    typeof value !== "string" ||
    !/^https:\/\/checkout\.paystack\.com\/[A-Za-z0-9_-]+$/.test(value)
  ) {
    throw new Blocked(
      "Checkout unavailable. Check the original order.",
      502
    );
  }

  return value;
}

export async function stockState(
  db: Firestore,
  tx: Transaction,
  order: DocumentSnapshot,
  detail: DocumentSnapshot
) {
  if (detail.get("stockReserved") !== true) {
    return "untracked";
  }

  const path = order.ref.path;

  const row = await tx.get(
    db.collection(queue).doc(fingerprint(path))
  );

  const d = row.data();

  if (
    !d ||
    d.order !== path ||
    !Number.isSafeInteger(d.expires)
  ) {
    return "review";
  }

  try {
    const lines = detail.get("receiptLines");
    const items = cart(lines);

    if (
      JSON.stringify(items) !== JSON.stringify(cart(d.items)) ||
      !Array.isArray(d.tracked) ||
      !d.tracked.length ||
      new Set(d.tracked).size !== d.tracked.length ||
      d.tracked.some(
        (id: string) => !items.some(x => x.id === id)
      )
    ) {
      return "review";
    }

    let sum = 0;

    for (const item of lines) {
      if (
        !Number.isSafeInteger(item.priceMinor) ||
        item.priceMinor < 0 ||
        item.currency !== order.get("currency")
      ) {
        return "review";
      }

      sum += item.priceMinor * item.quantity;
    }

    if (
      !Number.isSafeInteger(sum) ||
      !matches(
        sum,
        order.get("deliveryMinor") ?? 0,
        order.get("totalMinor")
      )
    ) {
      return "review";
    }

    if (d.state === "held") {
      return d.expires > Date.now()
        ? "held"
        : "expired";
    }

    if (d.state === "sold") {
      return "sold";
    }

    if (
      d.state === "released" ||
      d.state === "expired"
    ) {
      return "released";
    }
  } catch {
    return "review";
  }

  return "review";
}

export async function payable(
  db: Firestore,
  tx: Transaction,
  order: DocumentSnapshot,
  detail: DocumentSnapshot
) {
  if (
    !detail.get("emailVerifiedAt") ||
    detail.get("paymentReview") === true ||
    !["requested", "confirmed"].includes(
      detail.get("status")
    )
  ) {
    throw new Blocked(
      "Check order verification and status first.",
      409
    );
  }

  const state = await stockState(
    db,
    tx,
    order,
    detail
  );

  if (state === "untracked") {
    return;
  }

  if (
    state !== "held" ||
    (
      await tx.get(
        db.doc("settings/coreEngines")
      )
    ).get("inventorySettlement") !== true
  ) {
    throw new Blocked(
      "Stock hold unavailable. Review this order before accepting payment.",
      409
    );
  }
}

export async function settleStock(
  db: Firestore,
  tx: Transaction,
  order: DocumentSnapshot,
  detail: DocumentSnapshot,
  sell: boolean
) {
  const state = await stockState(
    db,
    tx,
    order,
    detail
  );

  if (
    state === "untracked" ||
    state === "review" ||
    state === "sold"
  ) {
    return state;
  }

  return reservation(
    db,
    tx,
    order.ref,
    sell ? "sell" : "release",
    detail.get("receiptLines")
  );
}

type Source =
  | {
      release: string;
      ticket?: string;
    }
  | {
      owner: string;
      project: string;
      id: string;
    };

export async function checkout(
  db: Firestore,
  source: Source,
  request: (
    key: string,
    path: string,
    payload: object
  ) => Promise<any>
) {
  const direct = "release" in source;

  const candidate =
    "shop-" +
    randomUUID().replaceAll("-", "");

  const state = await db.runTransaction(
    async tx => {
      const plan = direct
        ? await tx.get(
            db.doc(
              "coreWebsiteConversionPlans/" +
              source.release
            )
          )
        : null;

      const owner = direct
        ? plan!.get("owner")
        : source.owner;

      const project = direct
        ? plan!.get("project")
        : source.project;

      const pub = plan?.get("publicCatalogue");

      if (
        !safeId(owner) ||
        !safeId(project) ||
        (
          direct &&
          (
            pub?.enabled !== true ||
            !Array.isArray(pub.productIds)
          )
        )
      ) {
        throw new AccessDenied();
      }

      const { root } = await orderAccess(
        db,
        tx,
        owner,
        owner,
        project
      );

      const code = fingerprint(
        JSON.stringify([owner, project])
      );

      const connection = db.doc(
        "shopMerchantConnections/" + code
      );

      const [env, row] = await tx.getAll(
        root,
        connection
      );

      const key = await lookup(code, tx);

      if (
        !key ||
        key === process.env.PAYSTACK_SECRET_KEY ||
        row.get("enabled") !== true ||
        row.get("owner") !== owner ||
        row.get("project") !== project ||
        row.get("keyId") !== fingerprint(key) ||
        (
          direct &&
          (
            row.get("direct") !== true ||
            !/^sk_live_[a-zA-Z0-9]+$/.test(key) ||
            env.get("activeReviewId") !==
              source.release
          )
        )
      ) {
        if (direct) {
          return {
            kind: "done" as const,
            result: { available: false }
          };
        }

        throw new Blocked(
          "Activate merchant payments first.",
          409
        );
      }

      if (direct && !source.ticket) {
        return {
          kind: "done" as const,
          result: { available: true }
        };
      }

      const id = direct
        ? fingerprint(
            JSON.stringify([
              "public",
              source.release,
              source.ticket
            ])
          )
        : source.id;

      const order = root
        .collection("orders")
        .doc(id);

      const info = order
        .collection("_private")
        .doc("checkout");

      const [header, detail] =
        await tx.getAll(order, info);

      const total = header.get("totalMinor");

      const email =
        detail.get("email")?.toLowerCase();

      const release = detail.get("release");

      const prior =
        detail.get("paymentReference");

      if (
        !header.exists ||
        !email ||
        !release ||
        header.get("currency") !== "ZAR" ||
        !Number.isSafeInteger(total) ||
        total <= 0 ||
        (
          direct &&
          (
            header.get("customerKey") !==
              "guest_" + id ||
            release !== source.release
          )
        )
      ) {
        throw new AccessDenied();
      }

      if (
        direct &&
        prior &&
        detail.get("paymentStatus") === "paid" &&
        detail.get("status") !== "cancelled" &&
        !detail.get("paymentReview") &&
        (
          !detail.get("stockReserved") ||
          detail.get("stockSettlement") === "sold"
        )
      ) {
        return {
          kind: "done" as const,
          result: { paid: true }
        };
      }

      if (
        detail.get("status") !==
          (direct ? "requested" : "confirmed") ||

        detail.get("paymentStatus") !==
          (prior ? "pending" : "unpaid")
      ) {
        throw new Blocked(
          "Check order and payment status.",
          409
        );
      }

      await payable(db, tx, header, detail);

      const created =
        header.get("createdAt")?.toMillis();

      if (
        direct &&
        !prior &&
        (
          !Number.isSafeInteger(created) ||
          created > Date.now() ||
          Date.now() - created > 900000
        )
      ) {
        throw new Blocked(
          "Direct checkout expired. Contact the seller.",
          409
        );
      }

      const items = await tx.get(
        root
          .collection("orderItems")
          .where("orderId", "==", id)
          .limit(26)
      );

      if (!items.size || items.size > 25) {
        throw new AccessDenied();
      }

      const ids = items.docs.map(
        item => item.get("productId")
      );

      if (
        !ids.every(safeId) ||
        new Set(ids).size !== ids.length ||
        (
          direct &&
          ids.some(
            k => !pub.productIds.includes(k)
          )
        )
      ) {
        throw new AccessDenied();
      }

      const products = direct
        ? await tx.getAll(
            ...ids.map(
              k => root.collection("catalogue").doc(k)
            )
          )
        : [];

      let sum = 0;

      items.docs.forEach((line, i) => {
        const q = line.get("quantity");

        const unit = line.get("unitMinor");

        const receipt =
          detail.get("receiptLines")?.find(
            (p: { id: string }) =>
              p.id === ids[i]
          );

        if (
          !Number.isSafeInteger(q) ||
          q < 1 ||
          q > 9999 ||
          !Number.isSafeInteger(unit) ||
          unit < 0 ||
          line.get("orderId") !== id ||
          receipt?.quantity !== q ||
          receipt.priceMinor !== unit ||
          (
            direct &&
            (
              products[i].get("currency") !== "ZAR" ||
              products[i].get("priceMinor") !== unit
            )
          )
        ) {
          throw new Blocked(
            "Check order lines and prices.",
            409
          );
        }

        sum += q * unit;
      });

      if (
        !Number.isSafeInteger(sum) ||
        !matches(
          sum,
          header.get("deliveryMinor") ?? 0,
          total
        )
      ) {
        throw new AccessDenied();
      }

      const reference = prior || candidate;

      if (
        !/^shop-[a-f0-9]{32}$/.test(reference)
      ) {
        throw new AccessDenied();
      }

      const ref = db.doc(
        "shopPaymentReferences/" + reference
      );

      const mode = key.startsWith("sk_test_")
        ? "test"
        : "live";

      const now = Date.now();

      if (prior) {
        const bill = (await tx.get(ref)).data();

        if (
          !bill ||
          bill.code !== code ||
          bill.id !== id ||
          bill.owner !== owner ||
          bill.project !== project ||
          bill.release !== release ||
          bill.total !== total ||
          bill.currency !== "ZAR" ||
          bill.email !== email ||
          bill.keyId !== fingerprint(key) ||
          bill.mode !== mode ||
          bill.verified ||
          bill.manualReview ||
          (
            direct &&
            (
              !bill.direct ||
              now - bill.started > 900000
            )
          )
        ) {
          throw new Blocked(
            "Review the original payment.",
            409
          );
        }

        if (bill.url) {
          return {
            kind: "done" as const,

            result: {
              reference,
              url: approvedUrl(bill.url),
              test: mode === "test"
            }
          };
        }

        if (
          now - (bill.lastInit ?? bill.started) <
          60000
        ) {
          throw new Blocked(
            "Checkout pending. Retry in one minute.",
            409
          );
        }

        tx.update(ref, {
          lastInit: now
        });
      } else {
        tx.create(ref, {
          owner,
          project,
          id,
          code,
          mode,
          direct,
          release,

          reconcileAt: now + 120000,

          keyId: fingerprint(key),

          started: now,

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
      }

      return {
        kind: "init" as const,
        ref,
        key,
        total,
        email,
        release,
        reference,
        connection,
        order,
        info,
        version: row.get("version")
      };
    }
  );

  if (state.kind === "done") {
    return state.result;
  }

  const {
    ref,
    key,
    total,
    email,
    release,
    reference,
    connection,
    order,
    info,
    version
  } = state;

  const data = await request(
    key,
    "initialize",
    {
      reference,

      callback_url: callback(release),

      amount: total,

      email,

      currency: "ZAR"
    }
  );

  if (data.reference !== reference) {
    throw new Blocked(
      "Invalid transaction reference.",
      502
    );
  }

  const url = approvedUrl(
    data.authorization_url
  );

  await db.runTransaction(async tx => {
    const [row, header, detail, bill] =
      await tx.getAll(
        connection,
        order,
        info,
        ref
      );

    if (
      row.get("version") !== version ||
      row.get("enabled") !== true ||
      row.get("keyId") !== fingerprint(key) ||
      detail.get("status") !==
        (direct ? "requested" : "confirmed") ||
      detail.get("paymentStatus") !== "pending" ||
      detail.get("paymentReference") !== reference ||
      bill.get("verified") ||
      bill.get("manualReview") ||
      header.get("totalMinor") !== total
    ) {
      throw new AccessDenied();
    }

    await payable(db, tx, header, detail);

    tx.update(ref, { url });
  });

  return {
    reference,
    url,
    test: key.startsWith("sk_test_")
  };
}
