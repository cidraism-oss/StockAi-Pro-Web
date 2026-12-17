import "server-only";

import {
  cents,
  total,
  type Estimate
} from "./quotes";

type Rate = {
  cost: number;

  price: number;

  runningCost: number;

  monthly: number;

  verified: boolean;
};

type Plan = {
  engine: string;

  items: {
    id: string;

    title: string;
  }[];

  checks: string[];
};

export type Assessment = {
  fingerprint: string;

  verified: boolean;

  pages?: number;

  domain?:
    | "existing"
    | "subdomain"
    | "new";

  extras: {
    id: string;

    title: string;

    units: number;
  }[];

  rationale: string;
};

export function priceBrief(
  uid: string,

  version: number,

  fingerprint: string,

  plan: Plan,

  assessment: Assessment,

  rates: Record<string, Rate>
) {
  const {
    engine
  } = plan;

  const website =
    engine === "website";

  if (
    ![
      "website",

      "software",

      "apps",

      "business"
    ].includes(engine) ||

    assessment?.verified !== true ||

    assessment.fingerprint !==
      fingerprint ||

    !Array.isArray(
      assessment.extras
    ) ||

    assessment.extras.length > 50 ||

    typeof assessment.rationale !==
      "string" ||

    !assessment.rationale.trim() ||

    assessment.rationale.length >
      800 ||

    assessment.domain === "new" ||

    plan.items.some(
      x => x.id === "domain"
    )
  ) {
    throw Error(
      "Check scope"
    );
  }

  const rows: (
    Rate & {
      id: string;

      label: string;
    }
  )[] = [];

  function add(
    id: string,

    label: string,

    units = 1,

    price?: number,

    monthly?: number
  ) {
    const r = rates?.[id];

    if (
      !Object.hasOwn(
        rates ?? {},

        id
      ) ||

      r?.verified !== true ||

      ![
        r.cost,

        price ?? r.price,

        r.runningCost,

        monthly ?? r.monthly
      ].every(cents) ||

      !Number.isSafeInteger(
        units
      ) ||

      units < 1 ||

      units > 100000 ||

      rows.some(
        x => x.id === id
      )
    ) {
      throw Error(
        "Missing or invalid rate: " +
        id
      );
    }

    rows.push({
      id,

      label:
        units === 1

          ? label

          : label + " × " + units,

      verified: true,

      cost:
        r.cost * units,

      price:
        (
          price ?? r.price
        ) * units,

      runningCost:
        r.runningCost * units,

      monthly:
        (
          monthly ?? r.monthly
        ) * units
    });
  }

  if (website) {
    const {
      pages,
      domain
    } = assessment;

    if (
      !pages ||

      !Number.isSafeInteger(
        pages
      ) ||

      pages < 1 ||

      (
        domain !== "existing" &&

        domain !== "subdomain"
      )
    ) {
      throw Error(
        "Website details required"
      );
    }

    add(
      "website",

      "Website including up to four pages",

      1,

      49900,

      12500
    );

    if (pages > 4) {
      add(
        "extraPage",

        "Additional page",

        pages - 4,

        4900,

        0
      );
    }

    if (
      domain === "subdomain"
    ) {
      add(
        "subdomain",

        "StockAI-Pro subdomain",

        1,

        0,

        5000
      );
    }
  } else {
    add(
      engine,

      "Base " + engine
    );
  }

  for (
    const item of plan.items
  ) {
    add(
      item.id,

      item.title
    );
  }

  for (
    const extra of assessment.extras
  ) {
    if (
      !/^custom_[a-z0-9_]{1,60}$/.test(
        extra.id
      ) ||

      !cents(extra.units) ||

      typeof extra.title !== "string" ||

      !extra.title.trim() ||

      extra.title.length > 120
    ) {
      throw Error(
        "Check extras"
      );
    }

    add(
      extra.id,

      extra.title,

      extra.units
    );
  }

  const cost = total(
    rows.map(
      x => x.cost
    )
  );

  const price = total(
    rows.map(
      x => x.price
    )
  );

  const monthly = total(
    rows.map(
      x => x.monthly
    )
  );

  const runningCost = total(
    rows.map(
      x => x.runningCost
    )
  );

  if (!price) {
    throw Error(
      "Verify zero build price"
    );
  }

  const drivers = [...rows]
    .sort(
      (a, b) =>
        Math.max(
          b.cost,
          b.price
        ) -

        Math.max(
          a.cost,
          a.price
        )
    )
    .slice(0, 4)
    .map(
      r =>
        r.label +

        " (cost R" +

        (
          r.cost / 100
        ).toFixed(2) +

        ", price R" +

        (
          r.price / 100
        ).toFixed(2) +

        ")"
    )
    .join(", ");

  const estimate: Estimate = {
    customer: uid,

    engine,

    title:
      "Brief v" +

      version +

      " · " +

      engine,

    lines: rows.map(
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

    monthly,

    runningCost,

    reason:
      (
        price < cost ||

        monthly < runningCost

          ? "Below cost. "

          : ""
      ) +

      assessment.rationale.trim() +

      " | Largest items: " +

      drivers
  };

  return {
    estimate,

    rows,

    cost,

    price,

    monthly,

    runningCost
  };
}
