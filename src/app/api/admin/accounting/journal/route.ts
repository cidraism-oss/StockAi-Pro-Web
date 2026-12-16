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

const period =
  /^20\d\d-(0[1-9]|1[012])$/;

const today = () =>
  new Date(Date.now() + 7200000)
    .toISOString()
    .slice(0, 10);

const send = (
  body: unknown,
  status = 200
) =>
  Response.json(body, {
    status,

    headers: {
      "Cache-Control": "private, no-store"
    }
  });

async function owner(req: Request) {
  const u = await identity(req);

  if (
    u?.role !== "admin" ||
    u.uid !== process.env.STOCKAI_OWNER_UID
  ) {
    return null;
  }

  return {
    book: u.db.doc(
      "financeBooks/stockai"
    ),

    uid: u.uid
  };
}

export async function GET(req: Request) {
  try {
    const user = await owner(req);

    if (!user) {
      return send(
        {
          error: "Owner only"
        },
        403
      );
    }

    const q = new URL(
      req.url
    ).searchParams;

    const month = q.get("month") ?? "";

    if (!period.test(month)) {
      return send(
        {
          error: "Check month"
        },
        400
      );
    }

    const status = user.book
      .collection("periods")
      .doc(month);

    if (q.get("controls") === "1") {
      const [state, log] =
        await Promise.all([
          status.get(),

          status
            .collection("audit")
            .orderBy("at", "desc")
            .limit(30)
            .get()
        ]);

      return send({
        closed:
          state.get("closed") ?? false,

        version:
          state.get("version") ?? 0,

        log: log.docs.map(
          d => d.data()
        )
      });
    }

    const d = new Date(
      month + "-01T00:00:00Z"
    );

    d.setUTCMonth(
      d.getUTCMonth() - 1
    );

    const book = user.book.collection(
      "journal"
    );

    async function read(m: string) {
      const snap = await book
        .where(
          "date",
          ">=",
          m + "-01"
        )
        .where(
          "date",
          "<=",
          m + "-31"
        )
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

        read(
          d.toISOString().slice(0, 7)
        )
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
          "Check journal, access and 5,000-entry period limit"
      },
      503
    );
  }
}

export async function POST(
  req: Request
) {
  try {
    const user = await owner(req);

    if (!user) {
      return send(
        {
          error: "Owner only"
        },
        403
      );
    }

    const {
      book,
      uid
    } = user;

    const {
      action = "post",
      ref,
      date,
      debit,
      credit,
      amount,
      month,
      version,
      reason
    } = await req.json();

    if (
      ![
        "post",
        "close",
        "reopen",
        "reverse"
      ].includes(action)
    ) {
      return send(
        {
          error: "Invalid action"
        },
        400
      );
    }

    const m =
      action === "post"
        ? date?.slice(0, 7)
        : month;

    if (
      typeof m !== "string" ||
      !period.test(m)
    ) {
      return send(
        {
          error: "Check month"
        },
        400
      );
    }

    if (
      action !== "post" &&
      (
        typeof reason !== "string" ||
        reason.trim().length < 5 ||
        reason.length > 200
      )
    ) {
      return send(
        {
          error:
            "Give a reason of 5–200 characters"
        },
        400
      );
    }

    const state = book
      .collection("periods")
      .doc(m);

    const journal = book.collection(
      "journal"
    );

    const result =
      await book.firestore.runTransaction(
        async tx => {
          const s = await tx.get(state);

          const closed =
            s.get("closed") ?? false;

          const v =
            s.get("version") ?? 0;

          const audit = {
            action,
            by: uid,
            at: Date.now()
          };

          if (action === "post") {
            if (
              typeof amount !== "string" ||
              !/^\d{1,8}(\.\d{1,2})?$/.test(
                amount
              )
            ) {
              return {
                error: "Check amount"
              };
            }

            const e = {
              ref,
              date,
              debit,
              credit,
              cents: cents(amount)
            };

            if (!valid(e)) {
              return {
                error: "Check entry"
              };
            }

            const doc = journal.doc(ref);

            const old = await tx.get(doc);

            if (old.exists) {
              if (
                old.get("by") === uid &&
                !old.get("reversalOf") &&
                Object.entries(e).every(
                  ([k, x]) =>
                    old.get(k) === x
                )
              ) {
                return {
                  result: "repeat"
                };
              }

              return {
                error:
                  "Reference already used"
              };
            }

            if (closed) {
              return {
                error: "Journal month closed"
              };
            }

            tx.create(doc, {
              ...e,

              by: uid,

              postedAt: audit.at
            });

            tx.create(
              state
                .collection("audit")
                .doc(),

              {
                ...audit,
                ref
              }
            );

            return {
              result: "created"
            };
          }

          if (version !== v) {
            return {
              error:
                "Reload period status"
            };
          }

          if (action === "reverse") {
            if (
              closed ||
              typeof ref !== "string" ||
              !/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(
                ref
              )
            ) {
              return {
                error:
                  "Choose an open month and valid reference"
              };
            }

            const marker = book
              .collection("reversals")
              .doc(ref);

            const [source, used] =
              await tx.getAll(
                journal.doc(ref),
                marker
              );

            const row = source.data();

            if (
              !row ||
              row.ref !== ref ||
              row.by !== uid ||
              row.tag ||
              row.eventId ||
              row.reversalOf ||
              used.exists ||
              !valid(row as Entry)
            ) {
              return {
                error:
                  "Only unreversed manual entries by this owner can be reversed"
              };
            }

            const id =
              "REV-" +
              marker.parent
                .doc()
                .id
                .toUpperCase();

            const e = {
              ref: id,

              date,

              debit: row.credit,

              credit: row.debit,

              cents: row.cents
            };

            if (
              !valid(e) ||
              !date.startsWith(m + "-") ||
              date < row.date ||
              date > today()
            ) {
              return {
                error:
                  "Check correction date and posting month"
              };
            }

            tx.create(
              journal.doc(id),
              {
                ...e,

                reversalOf: ref,

                by: uid,

                postedAt: audit.at,

                reason
              }
            );

            tx.create(
              marker,
              {
                ...audit,
                id,
                reason
              }
            );

            tx.create(
              state
                .collection("audit")
                .doc(),

              {
                ...audit,
                ref,
                id,
                reason
              }
            );

            return {
              result: "Reversed as " + id
            };
          }

          const next =
            action === "close";

          if (
            next === closed ||
            (
              next &&
              m >= today().slice(0, 7)
            )
          ) {
            return {
              error:
                "Check period status. Only completed months can close."
            };
          }

          tx.set(
            state,
            {
              closed: next,

              version: v + 1,

              by: uid,

              at: audit.at
            }
          );

          tx.create(
            state
              .collection("audit")
              .doc(),

            {
              ...audit,

              reason,

              version: v + 1
            }
          );

          return {
            result:
              next
                ? "Closed"
                : "Reopened"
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
          "Posting unconfirmed. Reload before retrying."
      },
      503
    );
  }
}
