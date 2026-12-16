import "server-only";

import {
  createHash
} from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  valid,
  type Entry
} from "./finance";

const key = (
  s: unknown
): s is string =>
  typeof s === "string" &&
  /^[A-Za-z0-9_.-]{1,128}$/.test(s);

const hash = (...parts: string[]) =>
  createHash("sha256")
    .update(JSON.stringify(parts))
    .digest("hex")
    .toUpperCase();

const amount = (n: number) =>
  Number.isSafeInteger(n) &&
  n >= 0 &&
  n < 1e10;

export async function postFinance(
  db: Firestore,
  id: string
) {
  if (!key(id)) {
    throw Error("Invalid event ID");
  }

  const book = db.doc(
    "financeBooks/stockai"
  );

  const sales = book.collection(
    "sales"
  );

  return db.runTransaction(async tx => {
    const e = (
      await tx.get(
        book
          .collection("verifiedEvents")
          .doc(id)
      )
    ).data();

    if (
      !e ||
      e.verified !== true ||
      e.mode !== "live" ||
      e.status !== "success" ||
      e.currency !== "ZAR" ||
      !key(e.provider) ||
      !key(e.reference) ||
      !key(e.kind) ||
      !amount(e.cents) ||
      !e.cents ||
      !amount(e.vatCents) ||
      e.vatCents >= e.cents ||
      e.taxReviewed !== true ||
      !Number.isSafeInteger(e.at) ||
      e.at < 946677600000 ||
      e.at > Date.now()
    ) {
      throw Error("Unverified event");
    }

    const {
      provider,
      reference,
      kind,
      cents,
      vatCents,
      at
    } = e;

    const source =
      provider.toLowerCase();

    const date = new Date(
      at + 7200000
    )
      .toISOString()
      .slice(0, 10);

    const net = cents - vatCents;

    const saleKey = (ref: string) =>
      hash(
        source,
        "charge",
        ref
      );

    const receipt = book
      .collection("receipts")
      .doc(
        hash(
          source,
          kind,
          reference
        )
      );

    const signature = hash(
      String(cents),

      String(vatCents),

      String(at),

      JSON.stringify([
        e.product,
        e.chargeReference,
        e.category,
        e.deferred
      ])
    );

    const previous = await tx.get(
      receipt
    );

    if (previous.exists) {
      if (
        previous.get("signature") !==
        signature
      ) {
        throw Error("Conflict");
      }

      return {
        status: "repeat",

        refs: previous.get("refs")
      };
    }

    const period = book
      .collection("periods")
      .doc(
        date.slice(0, 7)
      );

    if (
      (await tx.get(period))
        .get("closed")
    ) {
      throw Error(
        "Journal month closed"
      );
    }

    const refs: string[] = [];

    function line(
      debit: Entry["debit"],
      credit: Entry["credit"],
      value: number,
      tag: string
    ) {
      if (!value) {
        return;
      }

      const ref = hash(
        receipt.id,
        tag
      );

      const entry = {
        ref,
        date,
        debit,
        credit,
        cents: value
      };

      if (!valid(entry)) {
        throw Error("Invalid line");
      }

      tx.create(
        book
          .collection("journal")
          .doc(ref),

        {
          ...entry,

          tag,

          eventId: id,

          receipt: receipt.id,

          postedAt: Date.now()
        }
      );

      refs.push(ref);
    }

    if (kind === "charge") {
      if (
        ![
          "subscription",
          "website",
          "app",
          "software",
          "credits"
        ].includes(e.product) ||
        typeof e.deferred !== "boolean" ||
        (
          e.product === "credits" &&
          !e.deferred
        )
      ) {
        throw Error("Review product");
      }

      const income =
        e.product === "subscription"
          ? "Subscriptions"
          : e.product === "credits"
            ? "Services"
            : "Builds";

      line(
        "Clearing",

        e.deferred
          ? "Payables"
          : income,

        net,

        "sale"
      );

      line(
        "Clearing",
        "Payables",
        vatCents,
        "outputVAT"
      );

      tx.create(
        sales.doc(
          saleKey(reference)
        ),

        {
          income,

          at,

          earned:
            e.deferred ? 0 : net,

          held:
            e.deferred ? net : 0,

          tax: vatCents
        }
      );
    } else if (
      kind === "refund" ||
      kind === "recognise"
    ) {
      if (!key(e.chargeReference)) {
        throw Error("Missing original");
      }

      const original = sales.doc(
        saleKey(e.chargeReference)
      );

      const s = (
        await tx.get(original)
      ).data();

      if (
        !s ||
        at < s.at ||
        ![
          s.earned,
          s.held,
          s.tax
        ].every(amount) ||
        ![
          "Subscriptions",
          "Services",
          "Builds"
        ].includes(s.income)
      ) {
        throw Error("Review original");
      }

      if (kind === "recognise") {
        if (
          vatCents ||
          net > s.held
        ) {
          throw Error(
            "Excess recognition"
          );
        }

        line(
          "Payables",
          s.income,
          net,
          "earned"
        );

        tx.update(
          original,

          {
            held: s.held - net,

            earned: s.earned + net
          }
        );
      } else {
        if (
          typeof e.deferred !== "boolean"
        ) {
          throw Error("Review refund");
        }

        const field =
          e.deferred
            ? "held"
            : "earned";

        if (
          net > s[field] ||
          vatCents > s.tax ||
          (
            net === s.held + s.earned &&
            vatCents !== s.tax
          )
        ) {
          throw Error(
            "Review refund limits"
          );
        }

        line(
          e.deferred
            ? "Payables"
            : s.income,

          "Clearing",

          net,

          "refund"
        );

        line(
          "Payables",
          "Clearing",
          vatCents,
          "reverseVAT"
        );

        tx.update(
          original,

          {
            [field]: s[field] - net,

            tax: s.tax - vatCents
          }
        );
      }
    } else if (
      kind === "settlement" &&
      !vatCents
    ) {
      line(
        "Bank",
        "Clearing",
        cents,
        "deposit"
      );
    } else if (
      kind === "fee" ||
      kind === "expense"
    ) {
      const cost =
        kind === "fee"
          ? "Fees"
          : e.category;

      if (
        ![
          "Fees",
          "Hosting",
          "AI",
          "OtherCosts"
        ].includes(cost)
      ) {
        throw Error("Review expense");
      }

      const from =
        kind === "fee"
          ? "Clearing"
          : "Bank";

      line(
        cost,
        from,
        net,
        "cost"
      );

      line(
        "Receivables",
        from,
        vatCents,
        "inputVAT"
      );
    } else {
      throw Error(
        "Unsupported event"
      );
    }

    tx.create(
      receipt,

      {
        signature,

        refs,

        eventId: id,

        postedAt: Date.now()
      }
    );

    tx.create(
      period
        .collection("audit")
        .doc(),

      {
        action: kind,

        at: Date.now(),

        by: "billing",

        ref: reference,

        refs,

        eventId: id
      }
    );

    return {
      status: "posted",

      refs
    };
  });
}
