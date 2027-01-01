import {
  createHash
} from "node:crypto";

import type {
  Firestore,
  Transaction,
  DocumentReference
} from "firebase-admin/firestore";

import {
  cart,
  quantity,
  type Line
} from "./productQuantity";

import {
  movement,
  lowStock
} from "./productInventory";

export const queue =
  "coreStockReservations";

type Action =
  | "hold"
  | "sell"
  | "release"
  | "expire";

const path =
  /^tenants\/[a-zA-Z0-9_-]{1,128}\/projects\/project-[a-f0-9]{64}\/environments\/live-production\/orders\/[a-f0-9]{64}$/;

function key(order: string) {
  if (!path.test(order)) {
    throw Error("Invalid order path");
  }

  return createHash("sha256")
    .update(order)
    .digest("hex");
}

/*
  Invoke after all other transaction reads.

  A thrown error must abort the transaction.
*/

export async function reservation(
  db: Firestore,
  tx: Transaction,
  order: DocumentReference,
  action: Action,
  lines?: readonly Line[],
  now = Date.now(),
  ttl = 30 * 60_000
) {
  const ref = db
    .collection(queue)
    .doc(key(order.path));

  const row = await tx.get(ref);

  const saved = row.data();

  const items = cart(
    saved ? saved.items : lines
  );

  if (
    !Number.isSafeInteger(now) ||
    now < 0 ||
    ![
      "hold",
      "sell",
      "release",
      "expire"
    ].includes(action)
  ) {
    throw Error("Invalid request");
  }

  if (
    lines &&
    JSON.stringify(cart(lines)) !==
      JSON.stringify(items)
  ) {
    throw Error("Cart changed");
  }

  if (saved) {
    if (
      saved.order !== order.path ||

      ![
        "held",
        "sold",
        "released",
        "expired",
        "review"
      ].includes(saved.state) ||

      !Number.isSafeInteger(saved.expires)
    ) {
      throw Error("Invalid reservation");
    }

    if (saved.state !== "held") {
      if (
        action === "sell" &&
        [
          "released",
          "expired"
        ].includes(saved.state)
      ) {
        tx.update(ref, {
          state: "review",
          updated: now
        });

        return "review";
      }

      return saved.state as
        | "sold"
        | "released"
        | "expired"
        | "review";
    }

    if (
      action === "expire" &&
      now < saved.expires
    ) {
      return "held";
    }

    if (
      action === "hold" &&
      now < saved.expires
    ) {
      return "held";
    }
  } else if (
    action !== "hold" ||
    !lines ||
    !Number.isSafeInteger(ttl) ||
    ttl < 1 ||
    !Number.isSafeInteger(now + ttl)
  ) {
    throw Error(
      "Missing or invalid reservation"
    );
  }

  const expired =
    !!saved && now >= saved.expires;

  const state = !saved
    ? "held"
    : action === "sell"
      ? expired
        ? "review"
        : "sold"
      : expired
        ? "expired"
        : "released";

  const root = order.parent.parent!;

  const tracked: string[] =
    saved ? saved.tracked : [];

  if (
    !Array.isArray(tracked) ||

    new Set(tracked).size !==
      tracked.length ||

    tracked.some(
      id =>
        !items.some(
          item => item.id === id
        )
    )
  ) {
    throw Error("Invalid tracked lines");
  }

  const selected = saved
    ? items.filter(
        x => tracked.includes(x.id)
      )
    : items;

  const docs = selected.length
    ? await tx.getAll(
        ...selected.map(
          x =>
            root
              .collection("catalogue")
              .doc(x.id)
        )
      )
    : [];

  const changes = docs.flatMap(
    (doc, i) => {
      if (!doc.exists) {
        throw Error("Missing product");
      }

      const {
        id,
        quantity: count
      } = selected[i];

      if (!saved) {
        quantity(
          count,
          doc.get("limits")
        );

        if (
          doc.get("stock") === undefined
        ) {
          return [];
        }

        tracked.push(id);
      }

      const stock = movement(
        doc.get("stock"),

        count,

        state === "held"
          ? "hold"
          : state === "sold"
            ? "sell"
            : "release"
      );

      return [
        {
          ref: doc.ref,
          stock
        }
      ];
    }
  );

  for (const change of changes) {
    tx.update(change.ref, {
      stock: change.stock,

      lowStock:
        lowStock(change.stock)
    });
  }

  if (!saved) {
    tx.create(ref, {
      order: order.path,

      items,

      tracked,

      state,

      expires: now + ttl,

      due: now + ttl,

      updated: now
    });
  } else {
    tx.update(ref, {
      state,

      due: null,

      updated: now
    });
  }

  return state;
}

export async function expireOne(
  db: Firestore,
  ref: DocumentReference
) {
  return db.runTransaction(
    async tx => {
      const row = await tx.get(ref);

      const now = Date.now();

      if (
        !row.exists ||
        row.get("state") !== "held" ||
        row.get("due") > now
      ) {
        return "skipped";
      }

      const order = row.get("order");

      if (
        typeof order !== "string" ||

        key(order) !== ref.id ||

        row.get("due") !==
          row.get("expires")
      ) {
        throw Error(
          "Invalid expiry record"
        );
      }

      return reservation(
        db,
        tx,
        db.doc(order),
        "expire",
        undefined,
        now
      );
    }
  );
}
