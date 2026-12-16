import "server-only";

import {
  createHash
} from "node:crypto";

import type {
  Firestore,
  Transaction
} from "firebase-admin/firestore";

import {
  safeId,
  normalise,
  environment,
  type Feature
} from "./projectFinance";

import type {
  Quote
} from "./quotes";

export type RequestScope = {
  owner: string;

  project: string;

  mode: "test" | "live";

  brief: string;

  finance?: {
    version: number;

    selected: Feature[];
  };
};

export async function prepareDemo(
  db: Firestore,

  tx: Transaction,

  id: string,

  quote: Omit<Quote, "id">,

  scope: RequestScope
) {
  const {
    owner,
    project,
    mode,
    brief
  } = scope;

  if (
    !safeId(owner) ||
    !safeId(project) ||
    quote.customer !== owner ||
    ![
      "test",
      "live"
    ].includes(mode) ||
    typeof brief !== "string" ||
    !brief.trim() ||
    brief.length > 12000 ||
    ![
      "website",
      "apps",
      "software",
      "business"
    ].includes(quote.engine)
  ) {
    throw Error(
      "Invalid build scope"
    );
  }

  const customer = db
    .collection("customers")
    .doc(owner);

  const job = db
    .collection("coreBuildJobs")
    .doc(id);

  const [
    account,
    profile,
    p,
    plan,
    old
  ] = await tx.getAll(
    db
      .collection("users")
      .doc(owner),

    customer,

    db
      .collection("appBuilderPurchases")
      .doc(project),

    customer
      .collection("financePlans")
      .doc(project),

    job
  );

  if (
    !profile.exists ||
    account.get("role") !== "customer" ||
    p.get("ownerUid") !== owner ||
    environment(
      p.get("mode"),
      p.get("status")
    ) !== mode ||
    old.exists
  ) {
    throw Error(
      "Check project and job"
    );
  }

  const selected = normalise(
    scope.finance?.selected ?? []
  );

  const version =
    scope.finance?.version ?? 0;

  if (
    !Number.isSafeInteger(version) ||
    version < 0 ||
    (
      plan.get("version") ?? 0
    ) !== version ||
    (
      plan.exists &&
      (
        plan.get("by") !== owner ||
        plan.get("mode") !== mode
      )
    ) ||
    JSON.stringify(
      plan.get("selected") ?? []
    ) !== JSON.stringify(selected)
  ) {
    throw Error(
      "Financial scope changed"
    );
  }

  const key = createHash("sha256")
    .update(
      JSON.stringify([
        owner,
        project,
        mode
      ])
    )
    .digest("hex");

  const book = db
    .collection("customerFinanceBooks")
    .doc(key);

  const existing = selected.length
    ? await tx.get(book)
    : null;

  if (
    existing?.exists &&
    (
      existing.get("owner") !== owner ||
      existing.get("project") !== project ||
      existing.get("mode") !== mode
    )
  ) {
    throw Error(
      "Book mismatch"
    );
  }

  return () => {
    if (
      quote.status !== "automatic" &&
      quote.status !== "approved"
    ) {
      throw Error("Not approved");
    }

    const decision = quote.decision;

    if (
      quote.status === "approved" &&
      (
        !decision ||
        !process.env.STOCKAI_OWNER_UID ||
        decision.actor !==
          process.env.STOCKAI_OWNER_UID
      )
    ) {
      throw Error("Owner required");
    }

    const prices =
      decision?.prices ??
      quote.lines.map(l => l.price);

    const subtotal = prices.reduce(
      (n, x) => n + x,
      0
    );

    const price =
      decision?.total ?? subtotal;

    const monthly =
      decision?.monthly ?? quote.monthly;

    if (
      ![
        ...prices,
        subtotal,
        price,
        monthly
      ].every(
        n =>
          Number.isSafeInteger(n) &&
          n >= 0
      ) ||
      prices.length !== quote.lines.length
    ) {
      throw Error("Invalid pricing");
    }

    const now = Date.now();

    if (existing && !existing.exists) {
      tx.create(book, {
        owner,

        project,

        mode,

        created: now
      });
    }

    tx.create(job, {
      engine: quote.engine,

      status: "queued",

      progress: 0,

      stage: "Waiting",

      attempts: 0,

      tokens: 0,

      costCents: 0,

      updated: now,

      retryable: false,

      scope: {
        owner,

        project,

        mode,

        brief,

        quoteId: id,

        delivery: "demo",

        assistant: true,

        voice: true
      },

      pricing: {
        prices,

        subtotal,

        total: price,

        adjustment: price - subtotal,

        monthly,

        currency: "ZAR"
      },

      finance: selected.length
        ? {
            owner,

            project,

            mode,

            version,

            selected,

            book: key,

            currency: "ZAR",

            assistant: true,

            voice: true
          }
        : null
    });
  };
}
