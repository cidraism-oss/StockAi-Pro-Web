import {
  identity
} from "@/lib/identity";

import {
  readJson
} from "@/lib/uploadShield";

import {
  offer
} from "@/lib/domainQuote";

import {
  connect,
  available
} from "@/lib/domainsRegistrar";

const send = (
  data: object,
  status = 200
) =>
  Response.json(data, {
    status,

    headers: {
      "Cache-Control":
        "private, no-store"
    }
  });

export async function POST(
  req: Request
) {
  try {
    const user =
      await identity(req);

    if (
      user?.role !== "customer"
    ) {
      return send(
        {
          error:
            "Customer sign-in required."
        },
        403
      );
    }

    const {
      db,
      uid
    } = user;

    const {
      host,
      id
    } = await readJson(
      req,
      2048
    );

    if (
      typeof id !== "string" ||

      !/^brief-[a-f0-9]{64}$/.test(id)
    ) {
      return send(
        {
          error:
            "Reload your brief."
        },
        400
      );
    }

    const limit = db
      .collection("coreDomainLimits")
      .doc(uid);

    const q = await db.runTransaction(
      async (tx) => {
        const [
          cfg,
          last,
          platform
        ] = await tx.getAll(
          db.doc(
            "settings/domainRegistrar"
          ),

          limit,

          db.doc(
            "settings/platform"
          )
        );

        if (
          !platform.exists ||

          platform.get(
            "maintenance"
          ) === true ||

          Date.now() -
            (last.get("at") ?? 0) <
            3000
        ) {
          throw Error();
        }

        const q = offer(
          cfg.get("config"),
          host
        );

        tx.set(
          limit,
          {
            at: Date.now()
          }
        );

        return q;
      }
    );

    if (
      !(
        await available(
          q.host,
          await connect()
        )
      )
    ) {
      return send(
        {
          error:
            "Unavailable or premium domain. Try another name."
        },
        409
      );
    }

    const ref = db
      .collection("coreDomainOffers")
      .doc();

    await ref.create({
      uid,

      id,

      registration: q,

      expires:
        Date.now() + 900000
    });

    return send({
      token: ref.id,

      ...q
    });

  } catch {
    return send(
      {
        error:
          "Check the domain and supported suffix. If the registrar is busy, retry shortly."
      },
      409
    );
  }
}
