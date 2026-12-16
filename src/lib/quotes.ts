import "server-only";

import { database } from "./store";

export type Line = {
  label: string;
  cost: number;
  price: number;
};

export type Estimate = {
  customer: string;
  title: string;
  engine: string;
  reason: string;
  lines: Line[];
  monthly: number;
  runningCost: number;
};

export type Quote = Estimate & {
  id: string;
  threshold: number;
  status: string;
  created: number;

  decision?: {
    actor: string;
    at: number;
    note: string;
    prices: number[];
    total: number;
    monthly: number;
  };
};

export function cents(
  n: unknown
): n is number {
  return (
    typeof n === "number" &&
    Number.isSafeInteger(n) &&
    n >= 0
  );
}

export function total(
  values: number[]
) {
  const sum = values.reduce(
    (a, b) => a + b,
    0
  );

  if (
    !values.every(cents) ||
    !cents(sum)
  ) {
    throw Error("Invalid amount");
  }

  return sum;
}

export function classify(
  q: Estimate,
  threshold: number
) {
  if (
    !cents(threshold) ||
    !cents(q.monthly) ||
    !cents(q.runningCost) ||
    !Array.isArray(q.lines) ||
    !q.lines.length ||
    q.lines.length > 100 ||
    ![
      q.customer,
      q.title,
      q.engine,
      q.reason,
      ...q.lines.map(l => l.label)
    ].every(
      s =>
        typeof s === "string" &&
        s.trim() &&
        s.length <= 2000
    )
  ) {
    throw Error("Incomplete estimate");
  }

  const cost = total(
    q.lines.map(l => l.cost)
  );

  const price = total(
    q.lines.map(l => l.price)
  );

  return Math.max(cost, price) > threshold
    ? "pending"
    : "automatic";
}

// Called only by the trusted engine,
// once per immutable estimate ID.

export async function submitEstimate(
  id: string,
  q: Estimate
) {
  if (
    !/^[a-zA-Z0-9-]{1,100}$/.test(id)
  ) {
    throw Error("Invalid estimate ID");
  }

  const db = database();

  const ref = db
    .collection("coreQuotes")
    .doc(id);

  return db.runTransaction(
    async tx => {
      const settings = await tx.get(
        db.doc("settings/coreQuotes")
      );

      const threshold = settings.exists
        ? settings.get("threshold")
        : 1000000;

      const status = classify(
        q,
        threshold
      );

      const {
        customer,
        title,
        engine,
        reason,
        monthly,
        runningCost
      } = q;

      tx.create(ref, {
        customer,
        title,
        engine,
        reason,
        monthly,
        runningCost,

        lines: q.lines.map(
          ({
            label,
            cost,
            price
          }) => ({
            label,
            cost,
            price
          })
        ),

        status,
        threshold,

        created: Date.now()
      });

      return status;
    }
  );
}
