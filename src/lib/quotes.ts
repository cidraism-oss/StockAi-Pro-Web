import "server-only";

import {
  createHash
} from "node:crypto";

import {
  database
} from "./store";

import {
  prepareDemo,
  type RequestScope
} from "./coreDispatch";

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
    throw Error(
      "Incomplete estimate"
    );
  }

  return Math.max(
    total(
      q.lines.map(l => l.cost)
    ),

    total(
      q.lines.map(l => l.price)
    )
  ) > threshold
    ? "pending"
    : "automatic";
}

// Trusted services only.
// Supply scope only for an authorised demo.

export async function submitEstimate(
  id: string,

  q: Estimate,

  scope?: RequestScope
) {
  if (
    !/^[a-zA-Z0-9-]{1,100}$/.test(id)
  ) {
    throw Error(
      "Invalid estimate ID"
    );
  }

  const db = database();

  const ref = db
    .collection("coreQuotes")
    .doc(id);

  const link = db
    .collection("coreDemoRequests")
    .doc(id);

  const {
    customer,
    title,
    engine,
    reason,
    monthly,
    runningCost
  } = q;

  const estimate = {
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
    )
  };

  const request = scope
    ? {
        owner: scope.owner,

        project: scope.project,

        mode: scope.mode,

        brief: scope.brief,

        ...(
          scope.finance
            ? {
                finance: {
                  version:
                    scope.finance.version,

                  selected:
                    scope.finance.selected
                }
              }
            : {}
        )
      }
    : null;

  const fingerprint = createHash(
    "sha256"
  )
    .update(
      JSON.stringify([
        estimate,
        request
      ])
    )
    .digest("hex");

  return db.runTransaction(
    async tx => {
      const [
        settings,
        old
      ] = await tx.getAll(
        db.doc(
          "settings/coreQuotes"
        ),

        ref
      );

      if (old.exists) {
        if (
          old.get("fingerprint") !==
          fingerprint
        ) {
          throw Error(
            "Estimate ID conflict"
          );
        }

        return old.get(
          "status"
        ) as string;
      }

      const threshold =
        settings.exists
          ? settings.get("threshold")
          : 1000000;

      const status = classify(
        estimate,
        threshold
      );

      const quote = {
        ...estimate,

        status,

        threshold,

        created: Date.now()
      };

      const dispatch = request
        ? await prepareDemo(
            db,
            tx,
            id,
            quote,
            request
          )
        : null;

      tx.create(
        ref,

        {
          ...quote,

          fingerprint
        }
      );

      if (request) {
        tx.create(
          link,
          request
        );
      }

      if (status === "automatic") {
        dispatch?.();
      }

      return status;
    }
  );
}
