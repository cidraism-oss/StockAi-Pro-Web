import {
  AggregateField,
  type Query
} from "firebase-admin/firestore";

import {
  identity
} from "../../../../lib/identity";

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

async function count(q: Query) {
  return (
    await q.count().get()
  ).data().count;
}

async function amounts(
  q: Query,
  field: string
) {
  const live = q
    .where("mode", "==", "live")
    .where("currency", "==", "ZAR")
    .where(field, ">=", 0)
    .where(
      field,
      "<=",
      Number.MAX_SAFE_INTEGER
    );

  const result = (
    await live
      .aggregate({
        records: AggregateField.count(),

        cents: AggregateField.sum(field)
      })
      .get()
  ).data();

  if (
    !Number.isSafeInteger(result.cents)
  ) {
    throw Error("Invalid total");
  }

  return result;
}

export async function GET(req: Request) {
  try {
    const admin = await identity(req);

    if (admin?.role !== "admin") {
      return reply({}, 403);
    }

    const db = admin.db;

    const customers =
      db.collection("customers");

    const active = db
      .collection("subscriptions")
      .where("status", "==", "active");

    const payments = db
      .collection("payments")
      .where("status", "==", "success");

    const projects = db.collection(
      "appBuilderPurchases"
    );

    const demos = db.collection(
      "demo_sessions"
    );

    const now = Date.now();

    const offset = 7200000;

    const local = new Date(
      now + offset
    );

    const start = (i: number) =>
      Date.UTC(
        local.getUTCFullYear(),
        local.getUTCMonth() + i,
        1
      ) - offset;

    const during = (
      q: Query,
      field: string,
      i: number
    ) =>
      q
        .where(
          field,
          ">=",
          new Date(start(i))
        )
        .where(
          field,
          "<",
          new Date(
            Math.min(
              start(i + 1),
              now + 1
            )
          )
        );

    const [
      profiles,
      subscriptions,
      orders,
      liveOrders,
      pending,
      open,
      demoCount,
      paid
    ] = await Promise.all([
      count(customers),

      count(active),

      count(projects),

      count(
        projects.where(
          "mode",
          "==",
          "live"
        )
      ),

      count(
        db
          .collection("coreQuotes")
          .where(
            "status",
            "==",
            "pending"
          )
      ),

      count(
        db
          .collectionGroup(
            "supportTickets"
          )
          .where(
            "status",
            "==",
            "open"
          )
      ),

      count(
        during(
          demos,
          "createdAt",
          0
        )
      ),

      count(payments)
    ]);

    const [
      mrr,
      once,
      months
    ] = await Promise.all([
      amounts(
        active,
        "monthlyCents"
      ),

      amounts(
        payments,
        "onceOffCents"
      ),

      Promise.all(
        [-5, -4, -3, -2, -1, 0].map(
          async i => {
            const [
              added,
              revenue
            ] = await Promise.all([
              count(
                during(
                  customers,
                  "createdAt",
                  i
                )
              ),

              amounts(
                during(
                  payments,
                  "paidAt",
                  i
                ),
                "amountCents"
              )
            ]);

            return {
              start: start(i),
              added,
              revenue
            };
          }
        )
      )
    ]);

    return reply({
      now,
      profiles,
      subscriptions,
      orders,
      liveOrders,
      pending,
      open,
      demoCount,
      paid,
      mrr,
      once,
      months
    });
  } catch {
    return reply({}, 503);
  }
}
