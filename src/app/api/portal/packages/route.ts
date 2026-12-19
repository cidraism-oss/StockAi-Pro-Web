import {
  createHash
} from "node:crypto";

import {
  FieldValue
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  safeId,
  environment
} from "@/lib/projectFinance";

import {
  creditPrice
} from "@/lib/briefPricing";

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

function products(
  data:
    FirebaseFirestore.DocumentData = {}
) {
  return Object.entries(data)
    .flatMap(([id, p]) =>
      /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(id) &&
      p &&
      typeof p.name === "string" &&
      p.name.trim() &&
      p.active !== false &&
      p.visible !== false &&
      p.hidden !== true &&
      p.published !== false &&
      p.comingSoon !== true
        ? [
            {
              id,

              name: p.name.trim()
            }
          ]
        : []
    );
}

async function handle(
  req: Request
) {
  try {
    const u =
      await identity(req);

    if (u?.role !== "customer") {
      return send(
        {
          error:
            "Customer access required."
        },
        403
      );
    }

    const {
      db,
      uid
    } = u;

    const catalogue = db.doc(
      "settings/app_pricing"
    );

    const customer = db.collection(
      "customers"
    ).doc(uid);

    const account = db.collection(
      "users"
    ).doc(uid);

    const purchases = db.collection(
      "appBuilderPurchases"
    );

    if (req.method === "GET") {
      const [
        profile,
        user,
        list
      ] = await db.getAll(
        customer,
        account,
        catalogue
      );

      if (
        !profile.exists ||
        user.get("role") !== "customer"
      ) {
        return send({}, 403);
      }

      const owned = await purchases
        .where(
          "ownerUid",
          "==",
          uid
        )
        .get();

      return send({
        products:
          products(list.data()),

        example:
          creditPrice(10000),

        projects: owned.docs.map(
          d => ({
            id: d.id,

            name:
              d.get("title") || d.id,

            mode: environment(
              d.get("mode"),

              d.get("status")
            )
          })
        )
      });
    }

    const b = await req
      .json()
      .catch(() => null);

    if (
      !safeId(b?.project) ||
      !safeId(b?.product)
    ) {
      return send(
        {
          error: "Check selection."
        },
        400
      );
    }

    const key =
      createHash("sha256")
        .update(
          JSON.stringify([
            b.project,
            b.product
          ])
        )
        .digest("hex");

    const lock = customer.collection(
      "packageRequests"
    ).doc(key);

    const tickets = customer.collection(
      "supportTickets"
    );

    return await db.runTransaction(
      async tx => {
        const [
          profile,
          user,
          list,
          project,
          prior
        ] = await tx.getAll(
          customer,

          account,

          catalogue,

          purchases.doc(b.project),

          lock
        );

        if (
          !profile.exists ||
          user.get("role") !==
            "customer" ||
          project.get("ownerUid") !== uid
        ) {
          return send(
            {
              error:
                "Project unavailable."
            },
            403
          );
        }

        const product = products(
          list.data()
        ).find(
          p => p.id === b.product
        );

        const mode = environment(
          project.get("mode"),

          project.get("status")
        );

        if (
          !product ||
          mode === "unconfirmed"
        ) {
          return send(
            {
              error:
                "Check project or software."
            },
            409
          );
        }

        if (prior.exists) {
          const old =
            await tx.get(
              tickets.doc(
                prior.get("ticket")
              )
            );

          if (
            old.exists &&
            old.get("status") !== "closed"
          ) {
            return send({
              message:
                "This request is already in Support."
            });
          }
        }

        const ticket =
          tickets.doc();

        tx.create(
          ticket,
          {
            customerId: uid,

            status: "open",

            priority: "normal",

            kind:
              "package-expansion",

            project:
              b.project,

            product:
              product.id,

            mode,

            assistant: true,

            voice: true,

            createdAt:
              FieldValue.serverTimestamp(),

            message:
              "Quote requested for " +
              product.name +
              " with AI and voice. Project " +
              b.project +
              " (" +
              mode +
              "). Please confirm setup and monthly changes before activation."
          }
        );

        tx.set(
          lock,
          {
            ticket: ticket.id
          }
        );

        return send({
          message:
            "Quote requested. Follow progress in Support. No charge made."
        });
      }
    );
  } catch {
    return send(
      {
        error:
          "Package service unavailable."
      },
      503
    );
  }
}

export {
  handle as GET,
  handle as POST
};
