import "server-only";

import {
  AggregateField,
  type Firestore,
  type Query
} from "firebase-admin/firestore";

/* ==========================================
   STOCKAI-PRO EXECUTIVE REPORTING ENGINE
   ========================================== */

export const kinds = [
  "daily",
  "weekly",
  "monthly",
  "annual"
] as const;

export type Kind =
  typeof kinds[number];

/* ==========================================
   SOUTH AFRICAN REPORTING CALENDAR
   ========================================== */

const offset = 7200000;

const day = 86400000;

const date = (ms: number) =>
  new Date(
    ms + offset
  ).toISOString().slice(0, 10);

/* ==========================================
   CALCULATE REPORTING BOUNDARIES
   ========================================== */

export function boundary(
  k: Kind,
  time: number
) {
  const d = new Date(
    time + offset
  );

  const y = d.getUTCFullYear();

  const m = d.getUTCMonth();

  const n = d.getUTCDate();

  if (k === "annual") {
    return Date.UTC(
      y,
      0,
      1
    ) - offset;
  }

  if (k === "monthly") {
    return Date.UTC(
      y,
      m,
      1
    ) - offset;
  }

  return Date.UTC(
    y,
    m,

    n - (
      k === "weekly"
        ? (d.getUTCDay() + 6) % 7
        : 0
    )
  ) - offset;
}

/* ==========================================
   DEFINE A COMPLETED REPORTING PERIOD
   ========================================== */

export function period(
  k: Kind,
  end: number
) {
  if (
    !Number.isSafeInteger(end) ||
    end !== boundary(k, end)
  ) {
    throw Error(
      "Invalid period"
    );
  }

  const start = boundary(
    k,
    end - 1
  );

  const next = boundary(
    k,

    end + day * (
      {
        daily: 1,
        weekly: 7,
        monthly: 32,
        annual: 366
      }[k]
    )
  );

  return {
    id:
      k + "-" + date(start),

    kind: k,

    start,

    end,

    next,

    label:
      date(start) +
      " to " +
      date(end - 1),

    /* One minute after midnight. */

    due:
      end + 60000
  };
}

/* ==========================================
   IDENTIFY THE OLDEST OUTSTANDING REPORT
   ========================================== */

export function due(
  next: Partial<Record<Kind, number>>,
  now: number
) {
  return kinds
    .flatMap(
      k =>
        next[k] === undefined
          ? []
          : [period(k, next[k]!)]
    )
    .filter(
      p => p.due <= now
    )
    .sort(
      (a, b) => a.end - b.end
    )[0];
}

/* ==========================================
   SAFE MONETARY CALCULATIONS
   ========================================== */

function amount(n: number) {
  if (
    !Number.isSafeInteger(n) ||
    n < 0
  ) {
    throw Error(
      "Invalid ledger amount"
    );
  }

  return n;
}

/* ==========================================
   CUSTOMER AI CREDIT CONSUMPTION
   ========================================== */

export function credits(
  rows: {
    path: string;
    charge: number;
    value: number;
  }[]
) {
  let billed = 0;

  let provider = 0;

  for (const r of rows) {
    /*
       Include only settled live customer
       wallet transactions.
    */

    if (
      !/^coreCreditAccounts\/[^/]+\/wallets\/live\/entries\/settle-[a-f0-9]{64}$/
        .test(r.path)
    ) {
      continue;
    }

    billed = amount(
      billed + amount(r.charge)
    );

    provider = amount(
      provider + amount(r.value)
    );
  }

  return {
    billed,
    provider
  };
}

/* ==========================================
   VALIDATED FIRESTORE AGGREGATIONS
   ========================================== */

async function totals(
  q: Query,
  field: string
) {
  const a = (
    await q.aggregate({
      count:
        AggregateField.count(),

      sum:
        AggregateField.sum(field)
    }).get()
  ).data();

  const valid = (
    await q
      .where(
        field,
        ">=",
        0
      )
      .where(
        field,
        "<=",
        Number.MAX_SAFE_INTEGER
      )
      .count()
      .get()
  ).data().count;

  if (valid !== a.count) {
    throw Error(
      "Incomplete money data"
    );
  }

  return {
    count: a.count,

    cents: amount(a.sum)
  };
}

/* ==========================================
   OPTIONAL METRICS
   ========================================== */

async function optional<T>(
  read: () => Promise<T>
) {
  try {
    return await read();
  } catch {
    return null;
  }
}

/* ==========================================
   COLLECT EXECUTIVE REPORT DATA
   ========================================== */

export async function collect(
  db: Firestore,

  p: ReturnType<typeof period>
) {
  const at = Date.now();

  const range = (
    q: Query,
    key: string
  ) =>
    q
      .where(
        key,
        ">=",
        new Date(p.start)
      )
      .where(
        key,
        "<",
        new Date(p.end)
      );

  const live = (name: string) =>
    db
      .collection(name)
      .where(
        "mode",
        "==",
        "live"
      );

  /* ========================================
     VERIFIED WEBSITE SALES
     ======================================== */

  const sales = await totals(
    range(
      live("payments"),
      "paidAt"
    )
      .where(
        "currency",
        "==",
        "ZAR"
      )
      .where(
        "status",
        "==",
        "success"
      )
      .where(
        "productType",
        "==",
        "website"
      ),

    "amountCents"
  );

  /* ========================================
     CUSTOMER AND OPERATING STATISTICS
     ======================================== */

  const [
    customers,
    subscriptions,
    wallet,
    build
  ] = await Promise.all([
    /* Customer profiles created. */

    optional(
      async () =>
        (
          await range(
            db.collection("customers"),
            "createdAt"
          )
            .count()
            .get()
        ).data().count
    ),

    /* Current verified subscriptions. */

    optional(
      () =>
        totals(
          live("subscriptions")
            .where(
              "verified",
              "==",
              true
            )
            .where(
              "status",
              "==",
              "active"
            )
            .where(
              "accessUntilMs",
              ">",
              at
            ),

          "monthlyCents"
        )
    ),

    /* Settled customer AI credits. */

    optional(
      async () => {
        const rows = await db
          .collectionGroup("entries")
          .where(
            "action",
            "==",
            "settle"
          )
          .where(
            "at",
            ">=",
            p.start
          )
          .where(
            "at",
            "<",
            p.end
          )
          .select(
            "charge",
            "value"
          )
          .limit(1001)
          .get();

        /*
           Prevent unexpectedly expensive
           reporting queries.

           Never publish truncated totals.
        */

        if (rows.size > 1000) {
          return null;
        }

        return credits(
          rows.docs.map(
            d => ({
              path: d.ref.path,

              charge:
                d.get("charge"),

              value:
                d.get("value")
            })
          )
        );
      }
    ),

    /* Metered external development AI costs. */

    optional(
      () =>
        totals(
          db
            .collection("coreBuildSpend")
            .where(
              "status",
              "==",
              "metered"
            )
            .where(
              "finished",
              ">=",
              p.start
            )
            .where(
              "finished",
              "<",
              p.end
            ),

          "costCents"
        )
    )
  ]);

  /* ========================================
     RETURN CONSOLIDATED REPORT
     ======================================== */

  return {
    ...p,

    at,

    sales,

    customers,

    subscriptions,

    wallet,

    build
  };
}

/* ==========================================
   SHARED REPORT TYPE
   ========================================== */

export type Report =
  Awaited<ReturnType<typeof collect>>;
