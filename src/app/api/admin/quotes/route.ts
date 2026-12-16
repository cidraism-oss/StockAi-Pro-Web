import {
  identity
} from "../../../../lib/identity";

import {
  cents,
  total,
  type Quote
} from "../../../../lib/quotes";

function reply(
  data: unknown,
  status = 200
) {
  return Response.json(data, {
    status,

    headers: {
      "Cache-Control":
        "private, no-store"
    }
  });
}

async function handle(req: Request) {
  try {
    const admin = await identity(req);

    if (
      !admin ||
      admin.role !== "admin"
    ) {
      return reply({}, 403);
    }

    const { db, uid } = admin;

    const settings = db.doc(
      "settings/coreQuotes"
    );

    const quotes = db.collection(
      "coreQuotes"
    );

    if (req.method === "GET") {
      const url = new URL(req.url);

      const history =
        url.searchParams.has("history");

      let query = history
        ? quotes.orderBy(
            "created",
            "desc"
          )
        : quotes.where(
            "status",
            "==",
            "pending"
          );

      const after =
        url.searchParams.get("after");

      if (after) {
        if (
          !/^[a-zA-Z0-9-]{1,100}$/.test(
            after
          )
        ) {
          return reply({}, 400);
        }

        const cursor = await quotes
          .doc(after)
          .get();

        if (!cursor.exists) {
          return reply({}, 409);
        }

        query = query.startAfter(cursor);
      }

      const [config, page] =
        await Promise.all([
          settings.get(),
          query.limit(11).get()
        ]);

      return reply({
        threshold: config.exists
          ? config.get("threshold")
          : 1000000,

        items: page.docs
          .slice(0, 10)
          .map(d => ({
            ...d.data(),
            id: d.id
          })),

        more: page.size > 10
      });
    }

    const b = await req
      .json()
      .catch(() => null);

    if (
      !b ||
      typeof b.note !== "string" ||
      b.note.length > 2000
    ) {
      return reply({}, 400);
    }

    const audit = db
      .collection("coreQuoteAudit")
      .doc();

    const result =
      await db.runTransaction(
        async tx => {
          const actor = uid;

          const at = Date.now();

          const note = b.note.trim();

          if (
            b.action === "threshold"
          ) {
            if (
              !cents(b.value) ||
              !note
            ) {
              return 400;
            }

            const config =
              await tx.get(settings);

            const before = config.exists
              ? config.get("threshold")
              : 1000000;

            if (
              b.before !== before
            ) {
              return 409;
            }

            tx.set(
              settings,
              {
                threshold: b.value
              },
              {
                merge: true
              }
            );

            tx.create(audit, {
              actor,
              at,
              note,
              before,
              after: b.value,
              action: "threshold"
            });

            return 200;
          }

          if (
            ![
              "approved",
              "rejected",
              "recalculate",
              "clarify"
            ].includes(b.action) ||
            typeof b.id !== "string" ||
            !/^[a-zA-Z0-9-]{1,100}$/.test(
              b.id
            ) ||
            !note
          ) {
            return 400;
          }

          const ref = quotes.doc(b.id);

          const q = (
            await tx.get(ref)
          ).data() as Quote | undefined;

          if (
            !q ||
            q.status !== "pending"
          ) {
            return 409;
          }

          if (
            !Array.isArray(b.prices) ||
            b.prices.length !==
              q.lines.length ||
            !b.prices.every(cents) ||
            !cents(b.monthly) ||
            !cents(b.total)
          ) {
            return 400;
          }

          const subtotal = total(
            b.prices
          );

          const decision = {
            actor,
            at,
            note,
            prices: b.prices,
            subtotal,
            total: b.total,
            monthly: b.monthly
          };

          tx.update(ref, {
            status: b.action,
            decision
          });

          tx.create(audit, {
            id: b.id,
            action: b.action,
            ...decision
          });

          return 200;
        }
      );

    return reply(
      {
        ok: result === 200
      },
      result
    );
  } catch {
    return reply({}, 503);
  }
}

export {
  handle as GET,
  handle as POST
};
