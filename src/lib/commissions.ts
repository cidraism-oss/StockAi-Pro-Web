import "server-only";

import {
  createHash
} from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

export const defaults = {
  first: 1500,
  renewal: 1500,
  revision: 0
};

export const validRate = (
  n: unknown
) =>
  Number.isInteger(n) &&
  Number(n) >= 0 &&
  Number(n) <= 10000;

export const monthOf = (
  ms: number
) =>
  new Date(ms + 7200000)
    .toISOString()
    .slice(0, 7);

const hash = (
  ...parts: unknown[]
) =>
  createHash("sha256")
    .update(JSON.stringify(parts))
    .digest("hex");

const key = (
  v: unknown
) =>
  typeof v === "string" &&
  /^[a-zA-Z0-9_-]{1,128}$/.test(v);

const safe = (
  n: number
) => {
  if (!Number.isSafeInteger(n)) {
    throw Error(
      "Invalid cents"
    );
  }

  return n;
};

function commission(
  base: number,
  rate: number
) {
  if (!validRate(rate)) {
    throw Error(
      "Invalid rate"
    );
  }

  return Number(
    (
      BigInt(safe(base)) *
      BigInt(rate) +
      BigInt(5000)
    ) / BigInt(10000)
  );
}

export async function postCommission(
  db: Firestore,
  id: string
) {
  if (!key(id)) {
    throw Error(
      "Invalid event ID"
    );
  }

  const source = db
    .collection(
      "verifiedCommissionEvents"
    )
    .doc(id);

  return db.runTransaction(
    async tx => {
      const e = (
        await tx.get(source)
      ).data();

      if (
        !e ||
        e.mode !== "live" ||
        e.currency !== "ZAR" ||
        e.verified !== true ||
        e.status !== "success" ||
        !key(e.reference) ||
        !key(e.repId) ||
        ![
          "charge",
          "refund",
          "payout"
        ].includes(e.kind) ||
        safe(e.cents) <= 0
      ) {
        throw Error(
          "Unverified event"
        );
      }

      const {
        kind,
        reference,
        repId,
        cents
      } = e;

      const entry = db
        .collection(
          "commissionLedger"
        )
        .doc(
          hash(kind, reference)
        );

      const account = db
        .collection(
          "commissionAccounts"
        )
        .doc(repId);

      const [
        posted,
        balance
      ] = await tx.getAll(
        entry,
        account
      );

      if (posted.exists) {
        if (
          posted.get("source") !== id
        ) {
          throw Error(
            "Reference already recorded"
          );
        }

        return false;
      }

      const now = Date.now();

      const current =
        balance.get("balance") ?? 0;

      let delta = 0;
      let paid = 0;
      let rate = 0;
      let category = kind;

      if (kind === "charge") {
        if (
          !key(e.subscriptionId) ||
          !Number.isSafeInteger(e.cycle) ||
          e.cycle < 1
        ) {
          throw Error(
            "Missing billing cycle"
          );
        }

        if (e.website === true) {
          if (
            !key(e.customerId) ||
            e.customerId === repId ||
            !key(e.code)
          ) {
            throw Error(
              "Invalid referral"
            );
          }

          const [
            link,
            code
          ] = await tx.getAll(
            db.doc(
              "customerReferrals/" +
              e.customerId
            ),

            db.doc(
              "referralCodes/" +
              e.code
            )
          );

          if (
            link.get("code") !== e.code ||
            link.get("repId") !== repId ||
            code.get("active") !== true ||
            code.get("repId") !== repId
          ) {
            throw Error(
              "Inactive referral"
            );
          }
        }

        const slot = db
          .collection(
            "commissionCycles"
          )
          .doc(
            hash(
              e.subscriptionId,
              e.cycle
            )
          );

        const [
          used,
          config
        ] = await tx.getAll(
          slot,

          db.doc(
            "settings/commissions"
          )
        );

        if (used.exists) {
          throw Error(
            "Cycle already credited"
          );
        }

        category =
          e.cycle === 1
            ? "first"
            : "renewal";

        const rates =
          config.data() ?? defaults;

        rate =
          category === "first"
            ? rates.first
            : rates.renewal;

        delta = commission(
          cents,
          rate
        );

        tx.create(slot, {
          reference,
          repId
        });
      } else if (kind === "refund") {
        if (!key(e.chargeReference)) {
          throw Error(
            "Missing payment"
          );
        }

        const original = db
          .collection(
            "commissionLedger"
          )
          .doc(
            hash(
              "charge",
              e.chargeReference
            )
          );

        const tracker = db
          .collection(
            "commissionRefunds"
          )
          .doc(original.id);

        const [
          charge,
          refunds
        ] = await tx.getAll(
          original,
          tracker
        );

        if (
          !charge.exists ||
          charge.get("repId") !== repId
        ) {
          throw Error(
            "Payment mismatch"
          );
        }

        const base =
          charge.get("cents");

        const previous =
          refunds.get("cents") ?? 0;

        const refunded = safe(
          previous + cents
        );

        if (refunded > base) {
          throw Error(
            "Excess refund"
          );
        }

        rate = charge.get("rate");

        delta =
          commission(
            base - refunded,
            rate
          ) -
          commission(
            base - previous,
            rate
          );

        tx.set(tracker, {
          cents: refunded
        });
      } else {
        paid = cents;

        delta = -paid;
      }

      tx.create(entry, {
        source: id,
        repId,
        reference,
        category,
        cents,
        rate,
        delta,
        paid,
        at: now,
        month: monthOf(now)
      });

      tx.set(account, {
        balance: safe(
          current + delta
        ),

        paid: safe(
          (
            balance.get("paid") ?? 0
          ) + paid
        )
      });

      return true;
    }
  );
}
