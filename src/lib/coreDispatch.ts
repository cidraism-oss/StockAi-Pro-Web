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

  scope: RequestScope,

  newTest = false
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

  const customer = db.collection(
    "customers"
  ).doc(owner);

  const job = db.collection(
    "coreBuildJobs"
  ).doc(id);

  const purchase = db.collection(
    "appBuilderPurchases"
  ).doc(project);

  const finance =
    customer.collection(
      "financePlans"
    ).doc(project);

  const [
    account,
    profile,
    p,
    plan,
    old
  ] = await tx.getAll(
    db.collection(
      "users"
    ).doc(owner),

    customer,

    purchase,

    finance,

    job
  );

  if (
    !profile.exists ||

    account.get(
      "role"
    ) !== "customer" ||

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

  if (newTest) {
    if (
      mode !== "test" ||

      process.env
        .CORE_TEST_CUSTOMER_UID !==
          owner ||

      p.exists ||

      plan.exists ||

      version !== (
        selected.length ? 1 : 0
      )
    ) {
      throw Error(
        "Invalid test project"
      );
    }
  } else {
    if (
      p.get(
        "ownerUid"
      ) !== owner ||

      environment(
        p.get("mode"),

        p.get("status")
      ) !== mode
    ) {
      throw Error(
        "Check project"
      );
    }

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
      ) !== JSON.stringify(
        selected
      )
    ) {
      throw Error(
        "Financial scope changed"
      );
    }
  }

  const key = createHash(
    "sha256"
  )
    .update(
      JSON.stringify([
        owner,

        project,

        mode
      ])
    )
    .digest("hex");

  const book = db.collection(
    "customerFinanceBooks"
  ).doc(key);

  const existing =
    selected.length

      ? await tx.get(book)

      : null;

  if (
    existing?.exists &&

    (
      newTest ||

      existing.get(
        "owner"
      ) !== owner ||

      existing.get(
        "project"
      ) !== project ||

      existing.get(
        "mode"
      ) !== mode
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
      throw Error(
        "Not approved"
      );
    }

    const decision =
      quote.decision;

    if (
      quote.status === "approved" &&

      (
        !decision ||

        !process.env.STOCKAI_OWNER_UID ||

        decision.actor !==
          process.env.STOCKAI_OWNER_UID
      )
    ) {
      throw Error(
        "Owner required"
      );
    }

    const prices =
      decision?.prices ??

      quote.lines.map(
        l => l.price
      );

    const subtotal =
      prices.reduce(
        (n, x) => n + x,

        0
      );

    const price =
      decision?.total ?? subtotal;

    const monthly =
      decision?.monthly ??
      quote.monthly;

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

      prices.length !==
        quote.lines.length
    ) {
      throw Error(
        "Invalid pricing"
      );
    }

    const now = Date.now();

    if (newTest) {
      tx.create(
        purchase,

        {
          ownerUid: owner,

          mode,

          status:
            "test_purchase",

          quoteId: id,

          title:
            quote.title,

          productType:
            quote.engine,

          revisionsUsed: 0,

          createdAt:
            new Date(now),

          ...(
            quote.engine === "website"

              ? {
                  revisionLimit: 4
                }

              : {}
          )
        }
      );

      if (selected.length) {
        tx.create(
          finance,

          {
            by: owner,

            mode,

            selected,

            version,

            updated: now
          }
        );
      }
    }

    if (
      existing &&
      !existing.exists
    ) {
      tx.create(
        book,

        {
          owner,

          project,

          mode,

          created: now
        }
      );
    }

    tx.create(
      job,

      {
        engine:
          quote.engine,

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

          adjustment:
            price - subtotal,

          monthly,

          currency: "ZAR"
        },

        finance:
          selected.length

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
      }
    );
  };
}
