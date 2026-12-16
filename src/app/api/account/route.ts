import {
  FieldValue
} from "firebase-admin/firestore";

import {
  identity
} from "../../../lib/identity";

export async function POST(req: Request) {
  try {
    const account = await identity(req);

    if (!account) {
      return Response.json(
        {},
        { status: 401 }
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
      typeof body?.contactName === "string"
        ? body.contactName.trim()
        : "";

    const companyName =
      typeof body?.companyName === "string"
        ? body.companyName.trim()
        : "";

    const customer = db
      .collection("customers")
      .doc(uid);

    const user = db
      .collection("users")
      .doc(uid);

    const state = await db.runTransaction(
      async tx => {
        const [profile, record] =
          await tx.getAll(customer, user);

        if (
          record.exists &&
          record.get("role") &&
          record.get("role") !== "customer"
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
        { status: 403 }
      );
    }

    return Response.json(
      state === "profile"
        ? { profile: true }
        : { path: "/customer-portal" }
    );
  } catch {
    return Response.json(
      {},
      { status: 503 }
    );
  }
}
