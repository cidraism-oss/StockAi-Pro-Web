import {
  AggregateField
} from "firebase-admin/firestore";

import {
  createHash
} from "node:crypto";

import {
  identity
} from "../../../../../lib/identity";

import {
  amount,
  statement,
  reconcile,
  type Line
} from "../../../../../lib/bankReview";

export const runtime = "nodejs";

const hash = (x: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(x))
    .digest("hex");

const send = (
  x: unknown,
  status = 200
) =>
  Response.json(x, {
    status,

    headers: {
      "Cache-Control": "private, no-store"
    }
  });

export async function POST(
  req: Request
) {
  try {
    const user = await identity(req);

    if (
      user?.role !== "admin" ||
      user.uid !== process.env.STOCKAI_OWNER_UID
    ) {
      return send(
        {
          error: "Owner only"
        },
        403
      );
    }

    const book = user.db.doc(
      "financeBooks/stockai"
    );

    const history = book.collection(
      "bankReviews"
    );

    const data = await req.json();

    if (data.action === "history") {
      const snap = await history
        .orderBy("at", "desc")
        .limit(30)
        .get();

      return send({
        history: snap.docs.map(
          d => d.data()
        )
      });
    }

    const {
      month,
      csv,
      action
    } = data;

    if (
      typeof month !== "string" ||
      !/^20\d\d-(0[1-9]|1[012])$/.test(
        month
      ) ||
      typeof csv !== "string" ||
      csv.length > 250000 ||
      ![
        "preview",
        "save"
      ].includes(action)
    ) {
      return send(
        {
          error:
            "Check month and CSV size"
        },
        400
      );
    }

    let bank;

    let opening;

    let closing;

    try {
      bank = statement(csv, month);

      bank.sort(
        (a, b) =>
          a.date.localeCompare(b.date) ||
          a.value - b.value ||
          a.ref.localeCompare(b.ref)
      );

      opening = amount(
        data.opening
      );

      closing = amount(
        data.closing
      );
    } catch (e) {
      return send(
        {
          error:
            e instanceof Error
              ? e.message
              : "Invalid CSV"
        },
        400
      );
    }

    const statementId = hash([
      month,

      opening,

      closing,

      bank
        .map(
          r => JSON.stringify(r)
        )
        .sort()
    ]);

    const journal = book.collection(
      "journal"
    );

    const before = (side: string) =>
      journal
        .where(
          side,
          "==",
          "Bank"
        )
        .where(
          "date",
          "<",
          month + "-01"
        )
        .aggregate({
          sum: AggregateField.sum("cents")
        });

    const current = journal
      .where(
        "date",
        ">=",
        month + "-01"
      )
      .where(
        "date",
        "<=",
        month + "-31"
      )
      .select(
        "ref",
        "date",
        "debit",
        "credit",
        "cents",
        "receipt"
      )
      .limit(10001);

    const result =
      await user.db.runTransaction(
        async tx => {
          const dr = (
            await tx.get(
              before("debit")
            )
          ).data().sum;

          const cr = (
            await tx.get(
              before("credit")
            )
          ).data().sum;

          const base = dr - cr;

          if (
            ![
              dr,
              cr,
              base
            ].every(Number.isSafeInteger)
          ) {
            throw Error(
              "Balance range"
            );
          }

          const snap = await tx.get(
            current
          );

          if (snap.size > 10000) {
            return {
              error:
                "Over 10,000 journal lines in this month"
            };
          }

          const lines = snap.docs.map(
            d => {
              const r = d.data();

              if (d.id !== r.ref) {
                throw Error(
                  "Reference mismatch"
                );
              }

              return r as Line;
            }
          );

          const review = reconcile(
            month,
            opening,
            closing,
            bank,
            lines
          );

          const t = review.totals;

          t.bookOpen = base;

          t.bookClose += base;

          t.openingGap =
            opening - base;

          t.closingGap =
            closing - t.bookClose;

          if (
            !Object.values(t).every(
              Number.isSafeInteger
            )
          ) {
            throw Error(
              "Balance range"
            );
          }

          review.balanced =
            bank.length > 0 &&
            !review.issues &&
            !review.outstanding.length &&
            !t.openingGap &&
            !t.statementGap &&
            !t.closingGap;

          const token = hash([
            statementId,
            review
          ]);

          const doc = history.doc(
            token
          );

          const saved =
            action === "save";

          let repeat = false;

          if (saved) {
            if (data.token !== token) {
              return {
                error:
                  "Data changed. Preview again."
              };
            }

            repeat = (
              await tx.get(doc)
            ).exists;

            if (!repeat) {
              tx.create(doc, {
                at: Date.now(),

                by: user.uid,

                month,

                statementId,

                balanced:
                  review.balanced,

                issues:
                  review.issues,

                unmatched:
                  review.outstanding.length,

                rows:
                  bank.length,

                totals: t,

                asOf:
                  snap.readTime.toMillis()
              });
            }
          }

          return {
            review,
            token,
            saved,
            repeat
          };
        }
      );

    return send(
      result,
      "error" in result ? 409 : 200
    );
  } catch {
    return send(
      {
        error:
          "Check Firebase, bank indexes and journal integrity."
      },
      503
    );
  }
}
