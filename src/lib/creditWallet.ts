import "server-only";

import { createHash } from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  ceiling,
  validate
} from "./chatPricing";

/* ==========================================
   STOCKAI-PRO CUSTOMER AI CREDIT WALLET
   ========================================== */

type Mode = "test" | "live";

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

function amount(n: number) {
  if (
    !Number.isSafeInteger(n) ||
    n < 0
  ) {
    throw Error("Invalid credit amount");
  }

  return n;
}

const hash = (s: string) =>
  createHash("sha256")
    .update(s)
    .digest("hex");

const taskId = (
  uid: string,
  mode: Mode,
  ref: string
) =>
  hash(
    JSON.stringify([uid, mode, ref])
  );

const chatId = /^chat-[a-f0-9]{64}$/;

/* ==========================================
   CUSTOMER WALLET REFERENCE
   ========================================== */

export function wallet(
  db: Firestore,
  uid: string,
  mode: Mode
) {
  if (
    !uid ||
    uid.includes("/") ||
    !["test", "live"].includes(mode)
  ) {
    throw Error("Invalid wallet");
  }

  return db
    .collection("coreCreditAccounts")
    .doc(uid)
    .collection("wallets")
    .doc(mode);
}

/* ==========================================
   POST CUSTOMER CREDIT TRANSACTION
   ========================================== */

export function postCredit(
  db: Firestore,
  uid: string,
  mode: Mode,
  e: Event
) {
  return apply(db, uid, mode, e, false);
}

async function apply(
  db: Firestore,
  uid: string,
  mode: Mode,
  e: Event,
  recovery: boolean
) {
  const root = wallet(db, uid, mode);

  const profile =
    db.collection("customers").doc(uid);

  if (
    typeof e.ref !== "string" ||
    !e.ref.trim() ||
    e.ref.length > 256 ||
    !["topup", "reserve", "settle"].includes(
      e.action
    )
  ) {
    throw Error("Invalid reference");
  }

  const key = hash(e.ref);

  const ledger = root.collection("entries");

  const entry =
    ledger.doc(e.action + "-" + key);

  const hold =
    ledger.doc("reserve-" + key);

  const task = db
    .collection("coreCreditRecovery")
    .doc(taskId(uid, mode, e.ref));

  const chat = chatId.test(e.ref);

  const value = amount(
    e.action === "topup"
      ? e.cents
      : e.action === "reserve"
        ? e.maximum
        : e.cost
  );

  return db.runTransaction(async tx => {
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
      throw Error("Unknown customer");
    }

    /* PREVENT DUPLICATE TRANSACTIONS */

    if (old.exists) {
      if (recovery) return 0;

      if (
        old.get("value") !== value ||
        old.get("ref") !== e.ref ||
        old.get("action") !== e.action ||
        !Number.isSafeInteger(old.get("delta"))
      ) {
        throw Error("Reference amount changed");
      }

      return old.get("delta") as number;
    }

    /* PROTECT EXISTING CUSTOMER BALANCES */

    if (
      !account.exists &&
      mode === "live" &&
      (
        (customer.get("aiCreditBalance") ?? 0) !== 0 ||
        (customer.get("aiCreditsUsed") ?? 0) !== 0
      )
    ) {
      throw Error("Reconcile previous credits first");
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
    let markup = 10;

    let carry = amount(
      account.get("markupCarry") ??
      ((provider % 10) * 10 + 50) % 100
    );

    if (carry > 99) {
      throw Error("Invalid rounding balance");
    }

    const at = Date.now();

    /* ======================================
       CUSTOMER CREDIT TOP-UP
       ====================================== */

    if (e.action === "topup") {
      if (!value) {
        throw Error("Empty top-up");
      }

      delta = value;
    }

    /* ======================================
       RESERVE CUSTOMER CREDITS
       ====================================== */

    else if (e.action === "reserve") {
      if (!value) {
        throw Error("Empty reservation");
      }

      if (chat) {
        const ticket = await tx.get(
          root.collection("assistantRequests")
            .doc(e.ref)
        );

        const start = ticket.get("at");

        if (
          ticket.get("state") !== "running" ||
          !Number.isSafeInteger(start) ||
          start > at ||
          at - start >= 180000
        ) {
          throw Error("Inactive request");
        }

        const pricing = validate(
          ticket.get("pricing")
        );

        if (
          !pricing.enabled ||
          value !== pricing.provider
        ) {
          throw Error("Invalid reservation");
        }

        markup = pricing.markup;

        tx.create(task, {
          uid,
          mode,
          ref: e.ref,
          due: at + 180000
        });
      }

      const limit = amount(
        ceiling(value, markup)
      );

      if (available < limit) {
        throw Error("Insufficient credits");
      }

      held = amount(held + limit);
      delta = -limit;
    }

    /* ======================================
       SETTLE CUSTOMER CREDIT USAGE
       ====================================== */

    else {
      const pending = await tx.get(hold);

      if (
        !pending.exists ||
        pending.get("closed") ||
        pending.get("ref") !== e.ref ||
        pending.get("action") !== "reserve" ||
        value > amount(pending.get("value"))
      ) {
        throw Error("Check reservation");
      }

      const reserved = amount(
        -pending.get("delta")
      );

      markup = amount(
        pending.get("markup") ?? 10
      );

      if (markup > 100) {
        throw Error("Invalid markup");
      }

      const extra = amount(
        value * markup + carry
      );

      charge = amount(
        value + Math.floor(extra / 100)
      );

      carry = extra % 100;

      delta = amount(reserved - charge);
      held = amount(held - reserved);
      used = amount(used + charge);
      provider = amount(provider + value);

      if (chat) {
        const ticket = root
          .collection("assistantRequests")
          .doc(e.ref);

        const [
          request,
          queue
        ] = await tx.getAll(
          ticket,
          task
        );

        const state = request.get("state");

        if (recovery) {
          if (
            !queue.exists ||
            amount(queue.get("due")) > at
          ) {
            return 0;
          }

          if (
            value ||
            !["running", "failed", "ready"].includes(state) ||
            queue.get("uid") !== uid ||
            queue.get("mode") !== mode ||
            queue.get("ref") !== e.ref
          ) {
            throw Error("Check interrupted request");
          }

          tx.update(ticket, {
            state: "failed",
            recoveredAt: at,
            priorState: state
          });
        } else if (
          state === "ready"
            ? request.get("cost") !== value
            : state !== "failed" || value !== 0
        ) {
          throw Error("Unverified settlement");
        }

        tx.delete(task);
      }

      tx.update(hold, {
        closed: true,
        closedAt: at
      });
    }

    /* ======================================
       UPDATE CREDIT ACCOUNT AND AUDIT TRAIL
       ====================================== */

    available = amount(available + delta);

    tx.create(entry, {
      action: e.action,
      ref: e.ref,
      value,
      delta,
      charge,
      available,
      at,
      recovery,
      markup,
      heldAfter: held,
      usedAfter: used,
      providerAfter: provider
    });

    tx.set(
      root,
      {
        available,
        held,
        used,
        provider,
        markupCarry: carry,
        at
      },
      {
        merge: true
      }
    );

    if (mode === "live") {
      tx.update(profile, {
        aiCreditBalance: available,
        aiCreditsUsed: used
      });
    }

    return delta;
  });
}

/* ==========================================
   AUTOMATIC CREDIT RECOVERY
   ========================================== */

export async function recoverCredits(
  db: Firestore
) {
  const tasks = await db
    .collection("coreCreditRecovery")
    .where("due", "<=", Date.now())
    .orderBy("due")
    .limit(25)
    .get();

  const result = {
    released: 0,
    skipped: 0,
    errors: 0
  };

  for (const doc of tasks.docs) {
    try {
      const {
        uid,
        mode,
        ref
      } = doc.data();

      if (
        taskId(uid, mode, ref) !== doc.id ||
        !chatId.test(ref)
      ) {
        throw Error("Invalid recovery task");
      }

      const delta = await apply(
        db,
        uid,
        mode,
        {
          action: "settle",
          ref,
          cost: 0
        },
        true
      );

      if (delta > 0) {
        result.released++;
      } else {
        result.skipped++;
      }
    } catch {
      result.errors++;

      await doc.ref.update(
        {
          due: Date.now() + 900000,
          review: true
        },
        {
          lastUpdateTime: doc.updateTime
        }
      ).catch(() => undefined);
    }
  }

  return result;
}
