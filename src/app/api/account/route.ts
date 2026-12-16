import {
  NextRequest,
  NextResponse
} from "next/server";

import {
  FieldValue
} from "firebase-admin/firestore";

import {
  identity
} from "../../../lib/identity";

import {
  cookieName,
  read,
  representative
} from "../../../lib/referrals";

export async function POST(
  req: NextRequest
) {
  try {
    const account =
      await identity(req);

    if (!account) {
      return Response.json(
        {},

        {
          status: 401
        }
      );
    }

    const {
      db,
      uid,
      email,
      role
    } = account;

    if (role === "admin") {
      return Response.json({
        path: "/admin-portal"
      });
    }

    if (role === "sales") {
      return Response.json({
        path: "/rep-portal"
      });
    }

    if (role === "partner") {
      return Response.json({
        path: "/partner-portal"
      });
    }

    const body = await req
      .json()
      .catch(() => null);

    const contactName =
      typeof body?.contactName ===
      "string"
        ? body.contactName.trim()
        : "";

    const companyName =
      typeof body?.companyName ===
      "string"
        ? body.companyName.trim()
        : "";

    const customer = db
      .collection("customers")
      .doc(uid);

    const user = db
      .collection("users")
      .doc(uid);

    const link = db
      .collection(
        "customerReferrals"
      )
      .doc(uid);

    const code = contactName
      ? read(
          req.cookies.get(
            cookieName
          )?.value
        )
      : "";

    const repId = code
      ? await representative(
          db,
          code
        )
      : null;

    const state =
      await db.runTransaction(
        async tx => {
          const [profile, record] =
            await tx.getAll(
              customer,
              user
            );

          if (
            record.exists &&
            record.get("role") &&
            record.get("role") !==
              "customer"
          ) {
            return "review";
          }

          if (!profile.exists) {
            if (
              !contactName ||
              contactName.length > 100 ||
              companyName.length > 150
            ) {
              return "profile";
            }

            if (
              repId &&
              repId !== uid &&
              !record.exists
            ) {
              const [ref, prior] =
                await tx.getAll(
                  db
                    .collection(
                      "referralCodes"
                    )
                    .doc(code),

                  link
                );

              if (
                !prior.exists &&
                ref.get("active") ===
                  true &&
                ref.get("repId") ===
                  repId
              ) {
                tx.create(link, {
                  repId,

                  code,

                  converted: false,

                  createdAt:
                    FieldValue.serverTimestamp()
                });
              }
            }

            tx.create(customer, {
              contactName,

              companyName,

              email,

              createdAt:
                FieldValue.serverTimestamp()
            });
          }

          if (!record.exists) {
            tx.create(user, {
              email,

              role: "customer",

              createdAt:
                FieldValue.serverTimestamp()
            });
          }

          return "ready";
        }
      );

    if (state === "review") {
      return Response.json(
        {},

        {
          status: 403
        }
      );
    }

    if (state === "profile") {
      return Response.json({
        profile: true
      });
    }

    const res = NextResponse.json({
      path: "/customer-portal"
    });

    res.cookies.set(
      cookieName,

      "",

      {
        secure: true,

        httpOnly: true,

        sameSite: "lax",

        path: "/",

        maxAge: 0
      }
    );

    return res;
  } catch {
    return Response.json(
      {},

      {
        status: 503
      }
    );
  }
}
