import "server-only";

import {
  description,
  type Registration
} from "./domainQuote";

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
  override?: boolean;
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

  registration?: Registration & {
    cost: number;
  };

  extras: {
    id: string;
    title: string;
    units: number;
  }[];

  rationale: string;
};

function scale(
  amount: number,
  percent: number
) {
  if (!cents(amount)) {
    throw Error("Invalid amount");
  }

  const result = Number(
    (
      BigInt(amount) *
      BigInt(percent) +
      BigInt(50)
    ) / BigInt(100)
  );

  if (!cents(result)) {
    throw Error("Amount too large");
  }

  return result;
}

export function creditPrice(
  cost: number
) {
  const price = scale(cost, 110);

  return {
    cost,
    markup: price - cost,
    price
  };
}

export function priceBrief(
  uid: string,
  version: number,
  fingerprint: string,
  plan: Plan,
  assessment: Assessment,
  rates: Record<string, Rate | number>
) {
  const {engine} = plan;

  const adjustment =
    rates?._adjustment ?? 0;

  const ids = plan.items.map(
    i => i.id
  );

  if (
    !Number.isSafeInteger(version) ||
    version < 1 ||
    !uid?.trim() ||
    !fingerprint?.trim() ||
    new Set(ids).size !== ids.length ||
    (
      engine !== "website" &&
      assessment?.registration !== undefined
    ) ||
    typeof adjustment !== "number" ||
    !Number.isInteger(adjustment) ||
    Math.abs(adjustment) > 20 ||
    !ids.includes("ai") ||
    !ids.includes("voice") ||
    ![
      "website",
      "apps",
      "business",
      "software"
    ].includes(engine) ||
    assessment?.verified !== true ||
    assessment.fingerprint !== fingerprint ||
    !Array.isArray(assessment.extras) ||
    assessment.extras.length > 50 ||
    typeof assessment.rationale !== "string" ||
    !assessment.rationale.trim() ||
    assessment.rationale.length > 800 ||
    assessment.domain === "new" ||
    ids.includes("domain") ||
    ids.includes("custom_hosting")
  ) {
    throw Error(
      "Check scope and pricing policy"
    );
  }

  const extraFactor = 100 + adjustment;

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
    once?: number,
    recurring?: number
  ) {
    const r = rates?.[id];

    if (
      !r ||
      typeof r !== "object" ||
      !Object.hasOwn(rates, id) ||
      r.verified !== true ||
      ![
        r.cost,
        r.price,
        r.runningCost,
        r.monthly
      ].every(cents) ||
      !cents(r.cost * units) ||
      !cents(r.runningCost * units) ||
      !cents(units) ||
      units < 1 ||
      units > 100000 ||
      rows.some(x => x.id === id)
    ) {
      throw Error(
        "Missing or invalid rate: " + id
      );
    }

    const included =
      id === "ai" ||
      id === "voice";

    const factor =
      id === engine ||
      [
        "subdomain",
        "extraPage",
        "custom_hosting"
      ].includes(id)
        ? 100
        : extraFactor;

    const price =
      r.override === true
        ? r.price
        : (once ?? r.price);

    const monthly =
      id === "website" &&
      assessment.domain === "subdomain"
        ? 0
        : r.override === true
          ? r.monthly
          : (recurring ?? r.monthly);

    rows.push({
      id,
      verified: true,

      label:
        included
          ? label + " (included)"
          : units === 1
            ? label
            : label + " × " + units,

      cost:
        r.cost * units,

      runningCost:
        r.runningCost * units,

      price:
        included
          ? 0
          : scale(
              price * units,
              factor
            ),

      monthly:
        included
          ? 0
          : scale(
              monthly * units,
              factor
            )
    });
  }

  if (engine === "website") {
    const {
      pages,
      domain
    } = assessment;

    if (
      !pages ||
      !cents(pages) ||
      pages > 100 ||
      ![
        "existing",
        "subdomain"
      ].includes(domain ?? "")
    ) {
      throw Error(
        "Check pages and domain"
      );
    }

    add(
      "website",
      "Website including up to four pages",
      1,
      49900,
      domain === "subdomain"
        ? 0
        : 12500
    );

    if (
      domain === "existing" &&
      Object.hasOwn(
        rates,
        "custom_hosting"
      )
    ) {
      const h = rates.custom_hosting;

      if (
        typeof h !== "object" ||
        !h ||
        h.cost !== 0 ||
        h.price !== 0
      ) {
        throw Error(
          "Hosting must be monthly"
        );
      }

      add(
        "custom_hosting",
        "Custom domain hosting"
      );
    }

    if (pages > 4) {
      add(
        "extraPage",
        "Additional page",
        pages - 4,
        4900,
        0
      );
    }

    if (assessment.registration) {
      const r = assessment.registration;

      if (
        domain !== "existing" ||
        !cents(r.cost) ||
        !cents(r.price) ||
        r.price < r.cost ||
        !r.cost
      ) {
        throw Error(
          "Invalid registration rate"
        );
      }

      rows.push({
        id: "domainRegistration",
        label: description(r),
        price: r.price,
        cost: r.cost,
        monthly: 0,
        runningCost: 0,
        verified: true
      });
    }

    if (domain === "subdomain") {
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

  for (const item of plan.items) {
    add(
      item.id,
      item.title
    );
  }

  for (const e of assessment.extras) {
    if (
      e.id === "custom_hosting" ||
      !/^custom_[a-z0-9_]{1,60}$/.test(e.id) ||
      typeof e.title !== "string" ||
      !e.title.trim() ||
      e.title.length > 120
    ) {
      throw Error(
        "Check extras"
      );
    }

    add(
      e.id,
      e.title,
      e.units
    );
  }

  const cost = total(
    rows.map(r => r.cost)
  );

  const price = total(
    rows.map(r => r.price)
  );

  const monthly = total(
    rows.map(r => r.monthly)
  );

  const runningCost = total(
    rows.map(r => r.runningCost)
  );

  if (!price) {
    throw Error(
      "Verify zero build price"
    );
  }

  const drivers = [...rows]
    .sort(
      (a, b) =>
        Math.max(b.cost, b.price) -
        Math.max(a.cost, a.price)
    )
    .slice(0, 4)
    .map(
      r =>
        r.label +
        " (cost R" +
        (r.cost / 100).toFixed(2) +
        ", price R" +
        (r.price / 100).toFixed(2) +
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
      ({label, cost, price}) => ({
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
      "Extra work " +
      adjustment +
      "%. " +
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
