import type {
  Report,
  Kind
} from "./executiveReports";

/* ==========================================
   STOCKAI-PRO EXECUTIVE REPORT PRESENTATION
   ========================================== */

export const schedules = {
  daily:
    "Daily",

  weekly:
    "Weekly · Monday",

  monthly:
    "Monthly · 1st",

  annual:
    "Annual · 1 January"
} satisfies Record<Kind, string>;

/* ==========================================
   SHARED DASHBOARD TYPES
   ========================================== */

export type Entry = {
  report: Report;
  state: string;
};

export type Activity = {
  reviews: number | null;
  orders: number | null;
  deployments: number | null;
  at: number;
};

export type Archive = {
  reports: Entry[];
  more: boolean;
};

export type Settings = {
  email: boolean;

  next:
    Partial<Record<Kind, number>>;
};

/* ==========================================
   SOUTH AFRICAN DATE AND TIME
   ========================================== */

export const sast = (
  ms: number
) =>
  new Date(
    ms + 7200000
  )
    .toISOString()
    .slice(0, 16)
    .replace("T", " ") +
  " SAST";

/* ==========================================
   REPORTING SCHEDULE INDICATORS
   ========================================== */

export function checks(
  s: Settings,
  now: number
) {
  return (
    Object.keys(schedules) as Kind[]
  ).map(
    kind => {
      const end = s.next[kind];

      const due =
        end === undefined
          ? null
          : end + 60000;

      return {
        kind,

        enabled:
          due !== null,

        label:
          due === null
            ? "Off"
            : (
                due <= now
                  ? "Due since "
                  : "Next "
              ) + sast(due)
      };
    }
  );
}

/* ==========================================
   REPORT METRICS
   ========================================== */

export function metrics(
  r: Report,
  a?: Activity
) {
  const n = (
    v?: number | null
  ) =>
    Number.isSafeInteger(v)
      ? String(v)
      : "Unavailable";

  const money = (
    v?: number
  ) =>
    v !== undefined &&
    Number.isSafeInteger(v)
      ? (v / 100).toFixed(2)
      : "Unavailable";

  return [
    [
      "Verified website payments",

      n(r.sales.count)
    ],

    [
      "Gross website receipts before refunds and fees (ZAR)",

      money(r.sales.cents)
    ],

    [
      "New customer profiles, all accounts",

      n(r.customers)
    ],

    [
      "Active verified subscriptions at collection",

      n(r.subscriptions?.count)
    ],

    [
      "Monthly recurring value at collection (ZAR)",

      money(r.subscriptions?.cents)
    ],

    [
      "Live wallet usage (ZAR)",

      money(r.wallet?.billed)
    ],

    [
      "Wallet provider cost (ZAR)",

      money(r.wallet?.provider)
    ],

    [
      "Metered build cost estimate, all modes (ZAR)",

      money(r.build?.cents)
    ],

    /* Additional operational activity. */

    ...(
      a
        ? [
            [
              "Live website review decisions",

              n(a.reviews)
            ],

            [
              "Live website purchase records created",

              n(a.orders)
            ],

            [
              "Live deployment requests created",

              n(a.deployments)
            ]
          ]
        : []
    )
  ];
}

/* ==========================================
   SAFE CSV CELL FORMATTING
   ========================================== */

function cell(
  value: string
) {
  const safe =
    /^[\s\uFEFF]*[=+@-]/.test(value)
      ? "'" + value
      : value;

  return (
    '"' +
    safe.replace(/"/g, '""') +
    '"'
  );
}

/* ==========================================
   EXCEL-COMPATIBLE CSV EXPORT
   ========================================== */

export function csv(
  entry: Entry,
  a?: Activity
) {
  const r = entry.report;

  return (
    "\uFEFF" +

    [
      [
        "StockAI-Pro",
        r.kind
      ],

      [
        "Period (SAST)",
        r.label
      ],

      [
        "Collected",
        sast(r.at)
      ],

      [
        "Delivery state",
        entry.state
      ],

      [
        "Activity queried",

        a
          ? sast(a.at)
          : "Excluded"
      ],

      ...metrics(
        r,
        a
      )
    ]
      .map(
        row =>
          row.map(cell).join(",")
      )
      .join("\r\n") +

    "\r\n"
  );
}
