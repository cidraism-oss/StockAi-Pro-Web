import {
  AggregateField
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  defaults,
  validate
} from "@/lib/chatPricing";

function send(
  body: unknown,
  status = 200
) {
  return Response.json(
    body,
    {
      status,

      headers: {
        "Cache-Control": "private, no-store"
      }
    }
  );
}

function add(
  a: number,
  b: number
) {
  if (
    !Number.isSafeInteger(b) ||

    b < 0 ||

    !Number.isSafeInteger(a + b)
  ) {
    throw Error("Invalid usage counter");
  }

  return a + b;
}

async function* documents(
  query: FirebaseFirestore.Query
) {
  const stream: AsyncIterable<unknown> =
    query.stream();

  for await (
    const row of stream
  ) {
    if (
      !row ||

      typeof row !== "object" ||

      !("get" in row) ||

      typeof row.get !== "function"
    ) {
      throw Error("Invalid report record");
    }

    yield row as FirebaseFirestore.QueryDocumentSnapshot;
  }
}

async function credits(
  db: FirebaseFirestore.Firestore,
  mode: string
) {
  const totals = {
    wallets: 0,

    available: 0,

    held: 0,

    used: 0,

    provider: 0,

    orders: 0,

    paid: 0
  };

  const wallets = db
    .collectionGroup("wallets")
    .select(
      "available",
      "held",
      "used",
      "provider"
    );

  for await (
    const doc of documents(wallets)
  ) {
    if (
      doc.id !== mode ||

      !/^coreCreditAccounts\/[^/]+\/wallets\/(test|live)$/.test(
        doc.ref.path
      )
    ) {
      continue;
    }

    totals.wallets++;

    for (
      const key of [
        "available",
        "held",
        "used",
        "provider"
      ] as const
    ) {
      totals[key] = add(
        totals[key],

        doc.get(key)
      );
    }
  }

  const orders = db
    .collectionGroup("orders")
    .where(
      "status",
      "==",
      "paid"
    )
    .where(
      "mode",
      "==",
      mode
    )
    .select(
      "amount",
      "uid"
    );

  for await (
    const doc of documents(orders)
  ) {
    const uid = doc.get("uid");

    if (
      typeof uid !== "string" ||

      !uid ||

      uid.includes("/") ||

      doc.ref.path !==
        "coreCreditAccounts/" +

        uid +

        "/wallets/" +

        mode +

        "/orders/" +

        doc.id ||

      !/^stockai-credit-[a-f0-9-]{36}$/.test(
        doc.id
      )
    ) {
      continue;
    }

    totals.orders++;

    totals.paid = add(
      totals.paid,

      doc.get("amount")
    );
  }

  return {
    ...totals,

    spread:
      totals.used -
      totals.provider,

    difference:
      totals.paid -

      add(
        add(
          totals.available,
          totals.held
        ),

        totals.used
      )
  };
}

async function packages(
  db: FirebaseFirestore.Firestore,
  mode: string
) {
  const rows = db
    .collectionGroup("artifacts")
    .where(
      "mode",
      "==",
      mode
    )
    .where(
      "receipt",
      ">=",
      "package-v1-"
    )
    .where(
      "receipt",
      "<",
      "package-v1."
    )
    .select(
      "bytes",
      "receipt"
    );

  let count = 0;

  let bytes = 0;

  for await (
    const doc of documents(rows)
  ) {
    if (
      !/^coreBuildJobs\/[^/]+\/artifacts\/package-v1$/.test(
        doc.ref.path
      ) ||

      !/^package-v1-[a-f0-9]{64}$/.test(
        doc.get("receipt")
      )
    ) {
      continue;
    }

    bytes = add(
      bytes,

      doc.get("bytes")
    );

    count++;
  }

  return {
    count,
    bytes
  };
}

export async function GET(req: Request) {
  try {
    const user = await identity(req);

    if (
      user?.role !== "admin" ||

      !process.env.STOCKAI_OWNER_UID ||

      user.uid !== process.env.STOCKAI_OWNER_UID
    ) {
      return send({}, 403);
    }

    const mode = new URL(
      req.url
    ).searchParams.get("mode");

    if (
      mode !== "test" &&
      mode !== "live"
    ) {
      return send({}, 400);
    }

    const {
      db
    } = user;

    const jobs = db
      .collection("coreBuildJobs")
      .where(
        "engine",
        "==",
        "website"
      )
      .where(
        "scope.delivery",
        "==",
        "demo"
      )
      .where(
        "scope.mode",
        "==",
        mode
      );

    const [
      pricing,
      wallet,
      storage,
      builds
    ] = await Promise.allSettled([
      db.doc(
        "settings/chatPricing"
      )
        .get()
        .then(
          d =>
            validate(
              d.data() ?? defaults
            ).markup
        ),

      credits(
        db,
        mode
      ),

      packages(
        db,
        mode
      ),

      jobs.aggregate({
        jobs:
          AggregateField.count(),

        tokens:
          AggregateField.sum(
            "tokens"
          ),

        cost:
          AggregateField.sum(
            "costCents"
          )
      })
        .get()
        .then(s => {
          const d = s.data();

          return {
            jobs: add(
              0,
              d.jobs
            ),

            tokens: add(
              0,
              d.tokens
            ),

            cost: add(
              0,
              d.cost
            )
          };
        })
    ]);

    return send({
      mode,

      at: Date.now(),

      markup:
        pricing.status === "fulfilled"
          ? pricing.value
          : null,

      wallet:
        wallet.status === "fulfilled"
          ? wallet.value
          : null,

      storage:
        storage.status === "fulfilled"
          ? storage.value
          : null,

      builds:
        builds.status === "fulfilled"
          ? builds.value
          : null
    });

  } catch {
    return send({}, 503);
  }
}
