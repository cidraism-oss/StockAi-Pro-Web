import {
  getApp
} from "firebase-admin/app";

import {
  getAuth
} from "firebase-admin/auth";

import {
  FieldPath
} from "firebase-admin/firestore";

import {
  identity
} from "../../../../lib/identity";

const str = (v: unknown) =>
  typeof v === "string"
    ? v.trim()
    : "";

const num = (v: unknown) =>
  typeof v === "number" &&
  Number.isFinite(v)
    ? v
    : null;

const valid = (s: string) =>
  !!s &&
  s.length <= 128 &&
  !s.includes("/") &&
  !/^\.{1,2}$/.test(s);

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
    const admin = await identity(req);

    if (admin?.role !== "admin") {
      return reply({}, 403);
    }

    const {
      db,
      uid: actor
    } = admin;

    const b = await req
      .json()
      .catch(() => null);

    const customers = db.collection(
      "customers"
    );

    if (b?.action === "search") {
      const term = str(
        b.term
      ).toLowerCase();

      let query = customers
        .select(
          "contactName",
          "fullName",
          "companyName",
          "email"
        )
        .orderBy(
          FieldPath.documentId()
        );

      if (b.after) {
        if (!valid(str(b.after))) {
          return reply({}, 400);
        }

        query = query.startAfter(
          b.after
        );
      }

      const page = await query
        .limit(101)
        .get();

      const rows = page.docs
        .slice(0, 100)
        .map(doc => {
          const d = doc.data();

          return {
            uid: doc.id,

            name:
              str(d.contactName) ||
              str(d.fullName),

            company:
              str(d.companyName),

            email:
              str(d.email)
          };
        })
        .filter(row =>
          Object.values(row).some(s =>
            s.toLowerCase().includes(
              term
            )
          )
        );

      return reply({
        rows,

        next:
          page.size > 100
            ? page.docs[99].id
            : ""
      });
    }

    const uid = str(b?.uid);

    if (!valid(uid)) {
      return reply({}, 400);
    }

    const ref = customers.doc(uid);

    const profile = (
      await ref.get()
    ).data();

    if (!profile) {
      return reply({}, 404);
    }

    const events = ref.collection(
      "adminEvents"
    );

    const auth = getAuth(
      getApp("stockai-web")
    );

    const user = await auth
      .getUser(uid)
      .catch(error => {
        if (
          error.code !==
          "auth/user-not-found"
        ) {
          throw error;
        }

        return null;
      });

    const role = (
      await db
        .collection("users")
        .doc(uid)
        .get()
    ).get("role");

    const canChange =
      !!user &&
      uid !== actor &&
      role === "customer" &&
      (
        !profile.role ||
        profile.role === "customer"
      ) &&
      (
        !user.customClaims?.role ||
        user.customClaims.role ===
          "customer"
      );

    if (b.action === "detail") {
      const owned = (
        name: string,
        key = "customerId"
      ) =>
        db
          .collection(name)
          .where(key, "==", uid)
          .limit(51)
          .get();

      const [
        subs,
        projects,
        licenses,
        payments,
        history
      ] = await Promise.all([
        owned("subscriptions"),

        owned(
          "appBuilderPurchases",
          "ownerUid"
        ),

        owned(
          "retail_licenses",
          "usedBy"
        ),

        db
          .collection("payments")
          .where(
            "customerId",
            "==",
            uid
          )
          .orderBy(
            "createdAt",
            "desc"
          )
          .limit(51)
          .get(),

        events
          .orderBy("at", "desc")
          .limit(30)
          .get()
      ]);

      const list = (
        snap: typeof subs
      ) =>
        snap.docs
          .slice(0, 50)
          .map(doc => {
            const d = doc.data();

            return {
              title:
                str(d.title) ||
                str(d.appId) ||
                str(d.softwareId) ||
                str(d.productType),

              status:
                str(d.status),

              plan:
                str(d.plan),

              seats:
                num(d.seats),

              test:
                d.mode === "test",

              reference:
                str(d.reference),

              time:
                num(
                  d.createdAt
                    ?.toMillis?.()
                ),

              amount:
                num(d.amountCents) !== null
                  ? d.amountCents / 100
                  : num(d.amount),

              currency:
                str(d.currency) ||
                "ZAR"
            };
          });

      return reply({
        uid,

        name:
          str(profile.contactName) ||
          str(profile.fullName),

        company:
          str(profile.companyName),

        email:
          user?.email ||
          str(profile.email),

        phone:
          str(profile.phone),

        balance:
          num(
            profile.aiCreditBalance
          ),

        used:
          num(
            profile.aiCreditsUsed
          ),

        disabled:
          user?.disabled ?? null,

        canChange,

        subscriptions:
          list(subs),

        projects:
          list(projects),

        licences:
          list(licenses),

        payments:
          list(payments),

        partial: [
          subs,
          projects,
          licenses,
          payments
        ].some(s => s.size > 50),

        history: history.docs.map(
          d => ({
            at: d.get("at"),

            actor: d.get("actor"),

            action: d.get("action"),

            note: d.get("note"),

            result: d.get("result")
          })
        )
      });
    }

    const note = str(b.note);

    if (
      !note ||
      note.length > 2000
    ) {
      return reply({}, 400);
    }

    const entry = {
      actor,
      at: Date.now(),
      action: b.action,
      note
    };

    if (b.action === "note") {
      await events.add({
        ...entry,
        result: "saved"
      });

      return reply({
        ok: true
      });
    }

    if (!canChange || !user) {
      return reply({}, 403);
    }

    if (
      ![
        "suspend",
        "restore"
      ].includes(b.action)
    ) {
      return reply({}, 400);
    }

    const disabled =
      b.action === "suspend";

    if (user.disabled === disabled) {
      return reply({}, 409);
    }

    const event = await events.add({
      ...entry,
      result: "requested"
    });

    try {
      await auth.updateUser(uid, {
        disabled
      });

      if (disabled) {
        await auth.revokeRefreshTokens(
          uid
        );
      }

      await event.update({
        result: "completed"
      });

      return reply({
        ok: true
      });
    } catch {
      await event.update({
        result: "check account"
      });

      return reply({}, 503);
    }
  } catch {
    return reply({}, 503);
  }
}
