import "server-only";

import {
  createHash
} from "node:crypto";

import {
  FieldPath,
  Timestamp,
  type DocumentReference,
  type QueryDocumentSnapshot
} from "firebase-admin/firestore";

import {
  valid,
  type Entry
} from "./finance";

import {
  add,
  reports,
  schema,
  type Days
} from "./financialReports";

function digest(
  id: string,
  days: Days
) {
  return createHash("sha256")
    .update(
      JSON.stringify([
        schema,

        id,

        Object.keys(days)
          .sort()
          .map(k => [
            k,

            days[k].count,

            days[k].dr,

            days[k].cr
          ])
      ])
    )
    .digest("hex");
}

function entry(
  doc: QueryDocumentSnapshot
) {
  const e = doc.data() as Entry;

  if (
    e.ref !== doc.id ||
    !valid(e)
  ) {
    throw Error("Journal integrity");
  }

  return e;
}

function range(
  book: DocumentReference,
  from: string,
  to: string
) {
  return book
    .collection("journal")
    .where(
      "date",
      ">=",
      from + "-01"
    )
    .where(
      "date",
      "<=",
      to + "-31"
    )
    .orderBy("date")
    .orderBy(
      FieldPath.documentId()
    )
    .select(
      "ref",
      "date",
      "debit",
      "credit",
      "cents"
    );
}

export async function summary(
  book: DocumentReference,
  month: string,
  start: number
) {
  const cache = book.collection(
    "reportMonths"
  );

  const result =
    await book.firestore.runTransaction(
      async tx => {
        const states = await tx.get(
          book
            .collection("periods")
            .where(
              FieldPath.documentId(),
              "<=",
              month
            )
        );

        const days: Days = {};

        const missing: {
          month: string;
          id: string;
        }[] = [];

        let from = "2000-01";

        let reused = 0;

        async function scan(
          to: string
        ) {
          if (from > to) {
            return;
          }

          const q = range(
            book,
            from,
            to
          ).limit(750);

          let last:
            | QueryDocumentSnapshot
            | undefined;

          while (true) {
            const snap = await tx.get(
              last
                ? q.startAfter(last)
                : q
            );

            for (const d of snap.docs) {
              add(
                days,
                entry(d)
              );
            }

            if (snap.size < 750) {
              break;
            }

            last =
              snap.docs[snap.size - 1];
          }
        }

        for (const state of states.docs) {
          const k = state.id;

          if (!state.get("closed")) {
            continue;
          }

          if (
            !/^20\d\d-(0[1-9]|1[012])$/.test(k) ||
            !Number.isSafeInteger(
              state.get("version")
            )
          ) {
            throw Error(
              "Invalid period"
            );
          }

          const id =
            k +
            "-" +
            state.get("version");

          const saved = (
            await tx.get(
              cache.doc(id)
            )
          ).data();

          if (
            !saved ||
            saved.schema !== schema
          ) {
            missing.push({
              month: k,
              id
            });

            continue;
          }

          const data =
            saved.days as Days;

          if (
            Object.keys(data).some(
              d => !d.startsWith(k + "-")
            ) ||
            digest(id, data) !==
              saved.checksum
          ) {
            throw Error(
              "Invalid cache"
            );
          }

          const [y, m] = k
            .split("-")
            .map(Number);

          await scan(
            new Date(
              Date.UTC(y, m - 2, 1)
            )
              .toISOString()
              .slice(0, 7)
          );

          Object.assign(days, data);

          from = new Date(
            Date.UTC(y, m, 1)
          )
            .toISOString()
            .slice(0, 7);

          reused++;
        }

        await scan(month);

        return {
          report: reports(
            days,
            month,
            start
          ),

          reused,

          days,

          missing,

          at:
            states.readTime.seconds +
            "." +
            states.readTime.nanoseconds
        };
      },

      {
        readOnly: true
      }
    );

  const {
    days,
    missing,
    report,
    at,
    reused
  } = result;

  for (
    let i = 0;
    i < missing.length;
    i += 100
  ) {
    const batch =
      book.firestore.batch();

    for (
      const item of missing.slice(
        i,
        i + 100
      )
    ) {
      const data = Object.fromEntries(
        Object.entries(days).filter(
          ([date]) =>
            date.startsWith(
              item.month + "-"
            )
        )
      );

      batch.set(
        cache.doc(item.id),

        {
          schema,

          days: data,

          checksum: digest(
            item.id,
            data
          )
        }
      );
    }

    await batch.commit();
  }

  return {
    ...report,

    at,

    reused,

    built: missing.length
  };
}

export async function ledger(
  book: DocumentReference,
  month: string,
  at: string,
  after: string
) {
  if (!/^\d+\.\d+$/.test(at)) {
    throw Error("Bad time");
  }

  const [seconds, nanos] = at
    .split(".")
    .map(Number);

  const readTime = new Timestamp(
    seconds,
    nanos
  );

  const ms = readTime.toMillis();

  if (
    !Number.isFinite(ms) ||
    Date.now() - ms > 3300000 ||
    ms > Date.now()
  ) {
    throw Error("Refresh report");
  }

  const [date, ref] =
    after.split("/");

  if (
    after &&
    (
      !date.startsWith(month + "-") ||
      !/^[A-Z0-9][A-Z0-9_-]{0,63}$/.test(
        ref
      )
    )
  ) {
    throw Error("Bad cursor");
  }

  const base = range(
    book,
    month,
    month
  );

  const q = after
    ? base.startAfter(date, ref)
    : base;

  return book.firestore.runTransaction(
    async tx => {
      const snap = await tx.get(
        q.limit(251)
      );

      const rows = snap.docs
        .slice(0, 250)
        .map(entry);

      const last = rows.at(-1);

      return {
        rows: rows.map(e => [
          e.date,

          e.ref,

          e.debit,

          e.credit,

          e.cents
        ]),

        next:
          snap.size > 250 && last
            ? last.date +
              "/" +
              last.ref
            : ""
      };
    },

    {
      readOnly: true,

      readTime
    }
  );
}
