import {
  FieldValue,
  Timestamp
} from "firebase-admin/firestore";

import {
  identity
} from "../../../lib/identity";

const text = (v: unknown) =>
  typeof v === "string" ? v.trim() : "";

const count = (v: unknown) =>
  typeof v === "number" &&
  Number.isSafeInteger(v) &&
  v >= 0
    ? v
    : null;

function reply(
  data: unknown,
  status = 200
) {
  return Response.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store"
    }
  });
}

async function portal(req: Request) {
  try {
    const account = await identity(req);

    if (!account) {
      return reply({}, 401);
    }

    const {
      db,
      uid,
      role,
      email
    } = account;

    if (role !== "customer") {
      return reply({}, 403);
    }

    const customer = db
      .collection("customers")
      .doc(uid);

    const [profile, user] =
      await db.getAll(
        customer,
        db.collection("users").doc(uid)
      );

    if (
      !profile.exists ||
      user.get("role") !== "customer"
    ) {
      return reply({}, 403);
    }

    const tickets = customer.collection(
      "supportTickets"
    );

    if (req.method === "POST") {
      const body = await req
        .json()
        .catch(() => null);

      const now =
        FieldValue.serverTimestamp();

      if (body?.action === "profile") {
        const contactName = text(
          body.contactName
        );

        const companyName = text(
          body.companyName
        );

        const phone = text(body.phone);

        if (
          !contactName ||
          contactName.length > 100 ||
          companyName.length > 150 ||
          phone.length > 32
        ) {
          return reply({}, 400);
        }

        await customer.update({
          contactName,
          companyName,
          phone,
          updatedAt: now
        });
      } else if (
        body?.action === "support"
      ) {
        const message = text(body.message);

        if (
          !message ||
          message.length > 2000
        ) {
          return reply({}, 400);
        }

        await tickets.add({
          message,
          customerId: uid,
          status: "open",
          createdAt: now
        });
      } else {
        return reply({}, 400);
      }

      return reply({ ok: true });
    }

    const owned = (
      name: string,
      field = "customerId"
    ) =>
      db
        .collection(name)
        .where(field, "==", uid)
        .get();

    const [
      subs,
      payments,
      projects,
      support
    ] = await Promise.all([
      owned("subscriptions"),

      owned("payments"),

      owned(
        "appBuilderPurchases",
        "ownerUid"
      ),

      tickets
        .orderBy("createdAt", "desc")
        .limit(20)
        .get()
    ]);

    const billing = (
      snapshot: typeof subs
    ) =>
      snapshot.docs
        .map(doc => {
          const d = doc.data();

          return {
            id: doc.id,

            app: text(d.appId),

            plan: text(d.plan),

            seats: count(d.seats),

            reference:
              text(d.reference) || doc.id,

            status: text(d.status),

            amount:
              typeof d.amount === "number" &&
              Number.isFinite(d.amount)
                ? d.amount
                : null,

            currency:
              text(d.currency) || "ZAR",

            time:
              d.createdAt instanceof Timestamp
                ? d.createdAt.toMillis()
                : null
          };
        })
        .sort(
          (a, b) =>
            (b.time ?? 0) -
            (a.time ?? 0)
        );

    return reply({
      uid,

      email,

      contactName: text(
        profile.get("contactName")
      ),

      companyName: text(
        profile.get("companyName")
      ),

      phone: text(
        profile.get("phone")
      ),

      balance: count(
        profile.get("aiCreditBalance")
      ),

      used: count(
        profile.get("aiCreditsUsed")
      ),

      subscriptions: billing(subs),

      payments: billing(payments),

      projects: projects.docs.map(doc => {
        const d = doc.data();

        return {
          id: doc.id,

          title:
            text(d.title) ||
            text(d.productType) ||
            "Project",

          status: text(d.status),

          test:
            d.mode === "test" ||
            d.status === "test_purchase",

          used: count(d.revisionsUsed),

          limit: count(d.revisionLimit)
        };
      }),

      tickets: support.docs.map(doc => ({
        id: doc.id,

        status: text(
          doc.get("status")
        ),

        message: text(
          doc.get("message")
        )
      }))
    });
  } catch {
    return reply({}, 503);
  }
}

export {
  portal as GET,
  portal as POST
};
