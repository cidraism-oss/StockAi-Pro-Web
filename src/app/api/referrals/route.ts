import {
  randomBytes
} from "node:crypto";

import {
  getAuth
} from "firebase-admin/auth";

import {
  getApp
} from "firebase-admin/app";

import {
  identity
} from "../../../lib/identity";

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
        "sales",
        "admin"
      ].includes(user.role)
    ) {
      return reply({}, 403);
    }

    const { db, uid } = user;

    const admin =
      user.role === "admin";

    let repId = uid;

    let email = user.email;

    if (admin) {
      const b = await req
        .json()
        .catch(() => null);

      email =
        typeof b?.email === "string"
          ? b.email.trim()
          : "";

      if (!email) {
        return reply({
          admin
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

    const index = db
      .collection(
        "repReferrals"
      )
      .doc(repId);

    const code =
      await db.runTransaction(
        async tx => {
          const existing =
            await tx.get(index);

          if (existing.exists) {
            return existing.get(
              "code"
            );
          }

          if (admin) {
            return "";
          }

          const value =
            randomBytes(16)
              .toString("hex");

          tx.create(
            db
              .collection(
                "referralCodes"
              )
              .doc(value),

            {
              repId,

              active: true
            }
          );

          tx.create(index, {
            code: value
          });

          return value;
        }
      );

    const links = db
      .collection(
        "customerReferrals"
      )
      .where(
        "repId",
        "==",
        repId
      );

    const [all, paid] =
      await Promise.all([
        links
          .count()
          .get(),

        links
          .where(
            "converted",
            "==",
            true
          )
          .count()
          .get()
      ]);

    return reply({
      admin,

      email,

      code,

      registered:
        all.data().count,

      converted:
        paid.data().count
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
