import {
  randomUUID
} from "node:crypto";

import {
  identity
} from "@/lib/identity";

import {
  wallet,
  postCredit
} from "@/lib/creditWallet";

const packs = [
  5000,
  10000,
  25000,
  50000
];

const send = (
  data: unknown,
  status = 200
) =>
  Response.json(data, {
    status,

    headers: {
      "Cache-Control":
        "private, no-store"
    }
  });

async function handle(
  req: Request
) {
  try {
    const u =
      await identity(req);

    if (
      u?.role !== "customer"
    ) {
      return send({}, 403);
    }

    const {
      db,
      uid,
      email
    } = u;

    const [
      customer,
      user
    ] = await db.getAll(
      db.collection(
        "customers"
      ).doc(uid),

      db.collection(
        "users"
      ).doc(uid)
    );

    if (
      !customer.exists ||
      user.get("role") !== "customer"
    ) {
      return send({}, 403);
    }

    const mode =
      process.env.CORE_TEST_CUSTOMER_UID === uid
        ? "test"
        : "live";

    const key =
      process.env.PAYSTACK_SECRET_KEY;

    const enabled =
      process.env.CORE_CREDIT_CHECKOUT ===
        mode &&
      !!key?.startsWith(
        "sk_" + mode + "_"
      );

    const root = wallet(
      db,
      uid,
      mode
    );

    const orders =
      root.collection("orders");

    const account =
      await root.get();

    const legacy =
      !account.exists &&
      mode === "live" &&
      (
        (
          customer.get(
            "aiCreditBalance"
          ) ?? 0
        ) !== 0 ||
        (
          customer.get(
            "aiCreditsUsed"
          ) ?? 0
        ) !== 0
      );

    if (req.method === "GET") {
      const [
        history,
        pending
      ] = await Promise.all([
        root.collection("entries")
          .orderBy("at", "desc")
          .limit(15)
          .get(),

        orders
          .where(
            "status",
            "==",
            "pending"
          )
          .limit(20)
          .get()
      ]);

      return send({
        mode,

        packs,

        enabled:
          enabled && !legacy,

        legacy,

        available:
          account.get("available") ?? 0,

        held:
          account.get("held") ?? 0,

        used:
          account.get("used") ?? 0,

        history:
          history.docs.map(
            d => ({
              at:
                d.get("at"),

              action:
                d.get("action"),

              delta:
                d.get("delta"),

              charge:
                d.get("charge")
            })
          ),

        pending:
          pending.docs.map(
            d => ({
              ref: d.id,

              amount:
                d.get("amount")
            })
          )
      });
    }

    if (
      !enabled ||
      legacy
    ) {
      return send(
        {
          error:
            "Checkout unavailable."
        },
        409
      );
    }

    const b = await req
      .json()
      .catch(() => null);

    async function paystack(
      path: string,
      body?: object
    ) {
      const res = await fetch(
        "https://api.paystack.co/transaction/" +
        path,
        {
          method:
            body ? "POST" : "GET",

          redirect: "error",

          cache: "no-store",

          signal:
            AbortSignal.timeout(15000),

          headers: {
            Authorization:
              "Bearer " + key,

            "Content-Type":
              "application/json"
          },

          body:
            body
              ? JSON.stringify(body)
              : undefined
        }
      );

      const result =
        await res.json();

      if (
        !res.ok ||
        result.status !== true
      ) {
        throw Error(
          "Provider unavailable"
        );
      }

      return result.data;
    }

    if (
      b?.action === "start" &&
      packs.includes(b.amount)
    ) {
      const reference =
        "stockai-credit-" +
        randomUUID();

      const order =
        orders.doc(reference);

      await order.create({
        uid,

        mode,

        amount: b.amount,

        email,

        status: "initialising",

        at: Date.now()
      });

      const data =
        await paystack(
          "initialize",
          {
            reference,

            email,

            amount: b.amount,

            currency: "ZAR"
          }
        );

      const url = new URL(
        data.authorization_url
      );

      if (
        data.reference !== reference ||
        url.origin !==
          "https://checkout.paystack.com"
      ) {
        throw Error(
          "Unexpected checkout"
        );
      }

      await order.update({
        status: "pending"
      });

      return send({
        url: url.href
      });
    }

    if (
      b?.action !== "verify" ||
      typeof b.ref !== "string" ||
      !/^stockai-credit-[a-f0-9-]{36}$/.test(
        b.ref
      )
    ) {
      return send({}, 400);
    }

    const order =
      orders.doc(b.ref);

    const saved =
      await order.get();

    if (
      saved.get("uid") !== uid ||
      saved.get("mode") !== mode ||
      ![
        "pending",
        "paid"
      ].includes(
        saved.get("status")
      )
    ) {
      return send({}, 403);
    }

    if (
      saved.get("status") === "paid"
    ) {
      return send({
        paid: true
      });
    }

    const data =
      await paystack(
        "verify/" + b.ref
      );

    if (
      data.status !== "success" ||
      data.reference !== b.ref ||
      data.domain !== mode ||
      data.currency !== "ZAR" ||
      data.amount !==
        saved.get("amount") ||
      data.customer?.email?.toLowerCase() !==
        saved.get("email").toLowerCase()
    ) {
      return send(
        {
          error:
            "Payment not confirmed. Check again before paying again."
        },
        409
      );
    }

    await postCredit(
      db,
      uid,
      mode,
      {
        action: "topup",

        ref: b.ref,

        cents: data.amount
      }
    );

    await order.update({
      status: "paid",

      paidAt: Date.now()
    });

    return send({
      paid: true
    });
  } catch {
    return send(
      {
        error:
          "Wallet unavailable. Check pending payments before retrying."
      },
      503
    );
  }
}

export {
  handle as GET,
  handle as POST
};
