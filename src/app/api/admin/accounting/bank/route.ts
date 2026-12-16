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
        .map(r => JSON.stringify(r))
        .sort()
    ]);

    const snap = await book
      .collection("journal")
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
      .limit(10001)
      .get();

    if (snap.size > 10000) {
      return send(
        {
          error:
            "Journal exceeds 10,000 rows. Review stopped."
        },
        409
      );
    }

    const lines = snap.docs.map(d => {
      const r = d.data();

      if (d.id !== r.ref) {
        throw Error(
          "Reference mismatch"
        );
      }

      return r as Line;
    });

    const review = reconcile(
      month,
      opening,
      closing,
      bank,
      lines
    );

    const token = hash([
      statementId,
      review
    ]);

    const doc = history.doc(token);

    let saved = false;

    let repeat = false;

    if (action === "save") {
      if (data.token !== token) {
        return send(
          {
            error:
              "Data changed. Preview again."
          },
          409
        );
      }

      repeat =
        await user.db.runTransaction(
          async tx => {
            if (
              (await tx.get(doc)).exists
            ) {
              return true;
            }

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

              totals:
                review.totals,

              asOf:
                snap.readTime.toMillis()
            });

            return false;
          }
        );

      saved = true;
    }

    return send({
      review,

      token,

      saved,

      repeat
    });
  } catch {
    return send(
      {
        error:
          "Check journal integrity and Firebase access."
      },
      503
    );
  }
}
