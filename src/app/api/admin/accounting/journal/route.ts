import {
  identity
} from "../../../../../lib/identity";

import {
  cents
} from "../../../../../lib/accounting";

import {
  analyse,
  valid,
  type Entry
} from "../../../../../lib/finance";

export const runtime = "nodejs";

function send(
  data: unknown,
  status = 200
) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store"
    }
  });
}

async function journal(req: Request) {
  const user = await identity(req);

  if (
    user?.role !== "admin" ||
    user.uid !== process.env.STOCKAI_OWNER_UID
  ) {
    return null;
  }

  return user.db
    .collection("financeBooks")
    .doc("stockai")
    .collection("journal");
}

export async function GET(req: Request) {
  try {
    const book = await journal(req);

    if (!book) {
      return send(
        {
          error: "Owner only"
        },
        403
      );
    }

    const month =
      new URL(req.url)
        .searchParams
        .get("month") ?? "";

    if (
      !/^20\d\d-(0[1-9]|1[012])$/.test(month)
    ) {
      return send(
        {
          error: "Select a month"
        },
        400
      );
    }

    const d = new Date(
      month + "-01T00:00:00Z"
    );

    d.setUTCMonth(
      d.getUTCMonth() - 1
    );

    const previous = d
      .toISOString()
      .slice(0, 7);

    async function read(m: string) {
      const snap = await book!
        .where("date", ">=", m + "-01")
        .where("date", "<=", m + "-31")
        .orderBy("date", "desc")
        .limit(5001)
        .get();

      return snap.docs.map(doc => {
        const {
          ref,
          date,
          debit,
          credit,
          cents
        } = doc.data();

        return {
          ref,
          date,
          debit,
          credit,
          cents
        } as Entry;
      });
    }

    const [rows, prior] =
      await Promise.all([
        read(month),
        read(previous)
      ]);

    return send({
      month,
      now: analyse(rows),
      prior: analyse(prior),
      rows
    });
  } catch {
    return send(
      {
        error:
          "Cannot verify journal or period exceeds 5,000 entries"
      },
      503
    );
  }
}

export async function POST(req: Request) {
  try {
    const book = await journal(req);

    if (!book) {
      return send(
        {
          error: "Owner only"
        },
        403
      );
    }

    const {
      ref,
      date,
      debit,
      credit,
      amount
    } = await req.json();

    if (
      typeof amount !== "string" ||
      !/^\d{1,8}(\.\d{1,2})?$/.test(amount)
    ) {
      return send(
        {
          error: "Invalid amount"
        },
        400
      );
    }

    const entry = {
      ref,
      date,
      debit,
      credit,
      cents: cents(amount)
    };

    if (!valid(entry)) {
      return send(
        {
          error: "Check entry and accounts"
        },
        400
      );
    }

    const doc = book.doc(ref);

    const result =
      await book.firestore.runTransaction(
        async tx => {
          const old = await tx.get(doc);

          if (old.exists) {
            return Object.entries(entry).every(
              ([k, v]) => old.get(k) === v
            )
              ? "repeat"
              : "conflict";
          }

          tx.create(doc, {
            ...entry,
            postedAt: Date.now(),
            by: process.env.STOCKAI_OWNER_UID
          });

          return "created";
        }
      );

    return result === "conflict"
      ? send(
          {
            error: "Reference already used"
          },
          409
        )
      : send({
          result
        });
  } catch {
    return send(
      {
        error:
          "Check journal before retrying with the same reference"
      },
      503
    );
  }
}
