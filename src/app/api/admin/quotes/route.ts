import {
  identity
} from "../../../../lib/identity";

import {
  cents,
  total,
  type Quote
} from "../../../../lib/quotes";

import {
  prepareDemo,
  type RequestScope
} from "../../../../lib/coreDispatch";

const reply = (
  body: unknown,
  status = 200
) =>
  Response.json(body, {
    status,

    headers: {
      "Cache-Control": "private, no-store"
    }
  });

async function handle(req: Request) {
  try {
    const admin = await identity(req);

    if (admin?.role !== "admin") {
      return reply({}, 403);
    }

    const {
      db,
      uid
    } = admin;

    const settings = db.doc(
      "settings/coreQuotes"
    );

    const quotes = db.collection(
      "coreQuotes"
    );

    const valid = (
      x: unknown
    ): x is string =>
      typeof x === "string" &&
      /^[a-zA-Z0-9-]{1,100}$/.test(x);

    if (req.method === "GET") {
      const url = new URL(req.url);

      let query =
        url.searchParams.has("history")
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
        if (!valid(after)) {
          return reply({}, 400);
        }

        const cursor = await quotes
          .doc(after)
          .get();

        if (!cursor.exists) {
          return reply({}, 409);
        }

        query = query.startAfter(
          cursor
        );
      }

      const [
        config,
        page
      ] = await Promise.all([
        settings.get(),

        query.limit(11).get()
      ]);

      return reply({
        threshold:
          config.exists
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

    if (
      uid !== process.env.STOCKAI_OWNER_UID
    ) {
      return reply({}, 403);
    }

    const b = await req
      .json()
      .catch(() => null);

    if (
      typeof b?.note !== "string" ||
      !b.note.trim() ||
      b.note.length > 2000
    ) {
      return reply({}, 400);
    }

    const audit = db
      .collection("coreQuoteAudit")
      .doc();

    const code =
      await db.runTransaction(
        async tx => {
          const actor = uid;

          const at = Date.now();

          const note = b.note.trim();

          if (b.action === "threshold") {
            if (!cents(b.value)) {
              return 400;
            }

            const config =
              await tx.get(settings);

            const before =
              config.exists
                ? config.get("threshold")
                : 1000000;

            if (b.before !== before) {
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
            !valid(b.id) ||
            ![
              "approved",
              "rejected",
              "recalculate",
              "clarify"
            ].includes(b.action)
          ) {
            return 400;
          }

          const ref = quotes.doc(
            b.id
          );

          const [
            saved,
            link
          ] = await tx.getAll(
            ref,

            db
              .collection("coreDemoRequests")
              .doc(b.id)
          );

          const q = saved.data() as
            | Quote
            | undefined;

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

          const decision = {
            actor,

            at,

            note,

            prices: b.prices,

            subtotal: total(
              b.prices
            ),

            total: b.total,

            monthly: b.monthly
          };

          if (
            b.action === "approved" &&
            link.exists
          ) {
            const dispatch =
              await prepareDemo(
                db,

                tx,

                b.id,

                {
                  ...q,

                  status: "approved",

                  decision
                },

                link.data() as RequestScope
              );

            dispatch();
          }

          tx.update(
            ref,

            {
              status: b.action,

              decision
            }
          );

          tx.create(
            audit,

            {
              id: b.id,

              action: b.action,

              ...decision
            }
          );

          return 200;
        }
      );

    return reply(
      {
        ok: code === 200
      },

      code
    );
  } catch {
    return reply(
      {
        error:
          "Check project, scope and quote status before retrying."
      },
      503
    );
  }
}

export {
  handle as GET,
  handle as POST
};
