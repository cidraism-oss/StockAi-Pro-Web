import {
  getApp
} from "firebase-admin/app";

import {
  getAuth
} from "firebase-admin/auth";

import {
  identity
} from "../../../lib/identity";

import {
  defaults,
  monthOf,
  validRate
} from "../../../lib/commissions";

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

export async function POST(
  req: Request
) {
  try {
    const user = await identity(req);

    if (
      !user ||
      ![
        "admin",
        "sales"
      ].includes(user.role)
    ) {
      return reply({}, 403);
    }

    const { db, uid } = user;

    const admin =
      user.role === "admin";

    const config = db.doc(
      "settings/commissions"
    );

    const b = await req
      .json()
      .catch(() => null);

    if (b?.action === "rates") {
      if (!admin) {
        return reply({}, 403);
      }

      const {
        first,
        renewal,
        reason
      } = b;

      if (
        !validRate(first) ||
        !validRate(renewal) ||
        typeof reason !== "string" ||
        !reason.trim() ||
        reason.length > 500
      ) {
        return reply({}, 400);
      }

      const event = db
        .collection(
          "commissionRateAudit"
        )
        .doc();

      const ok =
        await db.runTransaction(
          async tx => {
            const before = (
              await tx.get(config)
            ).data() ?? defaults;

            if (
              before.revision !==
              b.revision
            ) {
              return false;
            }

            const after = {
              first,

              renewal,

              revision:
                before.revision + 1
            };

            tx.set(config, after);

            tx.create(event, {
              actor: uid,

              at: Date.now(),

              before,

              after,

              reason: reason.trim()
            });

            return true;
          }
        );

      return reply(
        {
          ok
        },

        ok ? 200 : 409
      );
    }

    if (
      b?.action !== "statement"
    ) {
      return reply({}, 400);
    }

    const month =
      b.month ||
      monthOf(Date.now());

    if (
      typeof month !== "string" ||
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(
        month
      )
    ) {
      return reply({}, 400);
    }

    let repId = uid;

    let email = user.email;

    if (admin) {
      email =
        typeof b.email === "string"
          ? b.email.trim()
          : "";

      if (!email) {
        return reply({
          admin,

          month,

          rates:
            (
              await config.get()
            ).data() ?? defaults
        });
      }

      const rep = await getAuth(
        getApp("stockai-web")
      ).getUserByEmail(email);

      if (
        rep.customClaims?.role !==
        "sales"
      ) {
        return reply({}, 404);
      }

      repId = rep.uid;
    }

    const [
      settings,
      account,
      entries
    ] = await Promise.all([
      config.get(),

      db
        .collection(
          "commissionAccounts"
        )
        .doc(repId)
        .get(),

      db
        .collection(
          "commissionLedger"
        )
        .where(
          "repId",
          "==",
          repId
        )
        .where(
          "month",
          "==",
          month
        )
        .get()
    ]);

    const rows = entries.docs
      .map(d => {
        const {
          at,
          reference,
          category,
          cents,
          rate,
          delta
        } = d.data();

        return {
          at,

          reference,

          category,

          cents,

          rate,

          delta
        };
      })
      .sort(
        (a, b) => b.at - a.at
      );

    return reply({
      admin,

      month,

      email,

      rows,

      rates:
        settings.data() ?? defaults,

      balance:
        account.get("balance") ?? 0,

      paid:
        account.get("paid") ?? 0
    });
  } catch (e) {
    const code = (
      e as {
        code?: string;
      }
    )?.code;

    return reply(
      {},

      code === "auth/user-not-found" ||
      code === "auth/invalid-email"
        ? 404
        : 503
    );
  }
}
