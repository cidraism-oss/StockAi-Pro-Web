import "server-only";

import {
  createHash
} from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  creditPrice
} from "./briefPricing";

type Mode =
  | "test"
  | "live";

type Event =
  | {
      action: "topup";

      ref: string;

      cents: number;
    }
  | {
      action: "reserve";

      ref: string;

      maximum: number;
    }
  | {
      action: "settle";

      ref: string;

      cost: number;
    };

function amount(
  n: number
) {
  if (
    !Number.isSafeInteger(n) ||
    n < 0
  ) {
    throw Error(
      "Invalid credit amount"
    );
  }

  return n;
}

export function wallet(
  db: Firestore,
  uid: string,
  mode: Mode
) {
  if (
    !uid ||
    ![
      "test",
      "live"
    ].includes(mode)
  ) {
    throw Error(
      "Invalid wallet"
    );
  }

  return db.collection(
    "coreCreditAccounts"
  )
    .doc(uid)
    .collection("wallets")
    .doc(mode);
}

// Trusted server calls only.
// Costs and limits are in ZAR cents.

export async function postCredit(
  db: Firestore,
  uid: string,
  mode: Mode,
  e: Event
) {
  const root = wallet(
    db,
    uid,
    mode
  );

  const profile = db.collection(
    "customers"
  ).doc(uid);

  if (
    !e.ref ||
    e.ref.length > 256
  ) {
    throw Error(
      "Invalid reference"
    );
  }

  const key =
    createHash("sha256")
      .update(e.ref)
      .digest("hex");

  const ledger = root.collection(
    "entries"
  );

  const entry = ledger.doc(
    e.action + "-" + key
  );

  const hold = ledger.doc(
    "reserve-" + key
  );

  const value = amount(
    e.action === "topup"
      ? e.cents
      : e.action === "reserve"
        ? e.maximum
        : e.cost
  );

  return db.runTransaction(
    async tx => {
      const [
        account,
        customer,
        old
      ] = await tx.getAll(
        root,
        profile,
        entry
      );

      if (!customer.exists) {
        throw Error(
          "Unknown customer"
        );
      }

      if (old.exists) {
        if (
          old.get("value") !== value
        ) {
          throw Error(
            "Reference reused with different amount"
          );
        }

        return old.get(
          "delta"
        ) as number;
      }

      if (
        !account.exists &&
        mode === "live" &&
        (
          (
            customer.get(
              "aiCreditBalance"
            ) ?? 0
          ) !== 0 ||
          (
            customer.get(
              "aiCreditsUsed"
            ) ?? 0
          ) !== 0
        )
      ) {
        throw Error(
          "Reconcile previous credits first"
        );
      }

      let available = amount(
        account.get("available") ?? 0
      );

      let held = amount(
        account.get("held") ?? 0
      );

      let used = amount(
        account.get("used") ?? 0
      );

      let provider = amount(
        account.get("provider") ?? 0
      );

      let delta = 0;

      let charge = 0;

      if (e.action === "topup") {
        if (!value) {
          throw Error(
            "Empty top-up"
          );
        }

        delta = value;
      } else if (
        e.action === "reserve"
      ) {
        if (!value) {
          throw Error(
            "Empty reservation"
          );
        }

        const limit = amount(
          value +
          Math.ceil(value / 10)
        );

        held = amount(
          held + limit
        );

        delta = -limit;
      } else {
        const pending =
          await tx.get(hold);

        if (
          !pending.exists ||
          pending.get("closed") ||
          value > pending.get("value")
        ) {
          throw Error(
            "Check reservation"
          );
        }

        const reserved = amount(
          -pending.get("delta")
        );

        const next = amount(
          provider + value
        );

        charge = amount(
          creditPrice(next).price -
          creditPrice(provider).price
        );

        delta = amount(
          reserved - charge
        );

        held = amount(
          held - reserved
        );

        used = amount(
          used + charge
        );

        provider = next;

        tx.update(
          hold,
          {
            closed: true
          }
        );
      }

      available = amount(
        available + delta
      );

      const at = Date.now();

      tx.create(
        entry,
        {
          action: e.action,

          ref: e.ref,

          value,

          delta,

          charge,

          available,

          at
        }
      );

      tx.set(
        root,
        {
          available,

          held,

          used,

          provider,

          at
        },
        {
          merge: true
        }
      );

      if (mode === "live") {
        tx.update(
          profile,
          {
            aiCreditBalance:
              available,

            aiCreditsUsed:
              used
          }
        );
      }

      return delta;
    }
  );
}
