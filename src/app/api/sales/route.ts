import {
  getApp
} from "firebase-admin/app";

import {
  getAuth
} from "firebase-admin/auth";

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

const text = (v: unknown) =>
  typeof v === "string"
    ? v.trim()
    : "";

const valid = (id: string) =>
  /^[a-zA-Z0-9]{20}$/.test(id);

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

    const {
      uid,
      db,
      email
    } = user;

    const admin =
      user.role === "admin";

    const b = await req
      .json()
      .catch(() => null);

    const leads = db.collection(
      "salesLeads"
    );

    if (b?.action === "list") {
      const scope = admin
        ? leads
        : leads.where(
            "repId",
            "==",
            uid
          );

      let query = scope.orderBy(
        "updated",
        "desc"
      );

      if (b.after) {
        if (!valid(text(b.after))) {
          return reply({}, 400);
        }

        const cursor = await leads
          .doc(b.after)
          .get();

        if (
          !cursor.exists ||
          (
            !admin &&
            cursor.get("repId") !== uid
          )
        ) {
          return reply({}, 403);
        }

        query = query.startAfter(
          cursor
        );
      }

      const page = await query
        .limit(21)
        .get();

      const items = page.docs
        .slice(0, 20)
        .map(doc => {
          const {
            name,
            contact,
            product,
            stage,
            follow,
            note,
            repEmail,
            revision
          } = doc.data();

          return {
            id: doc.id,

            name,

            contact,

            product,

            stage,

            follow,

            note,

            repEmail,

            revision
          };
        });

      return reply({
        admin,

        items,

        next:
          page.size > 20
            ? page.docs[19].id
            : ""
      });
    }

    const create =
      b?.action === "create";

    const id = text(b?.id);

    if (
      !create &&
      (
        b?.action !== "update" ||
        !valid(id)
      )
    ) {
      return reply({}, 400);
    }

    const name = text(b.name);

    const contact = text(b.contact);

    const product = text(b.product);

    const follow = text(b.follow);

    const note = text(b.note);

    const stage = text(b.stage);

    if (
      !name ||
      !contact ||
      !product ||
      name.length > 150 ||
      contact.length > 254 ||
      product.length > 150 ||
      note.length > 1500 ||
      ![
        "New",
        "Contacted",
        "Qualified",
        "Proposal",
        "Won",
        "Lost"
      ].includes(stage)
    ) {
      return reply({}, 400);
    }

    if (
      follow &&
      (
        !/^\d{4}-\d{2}-\d{2}$/.test(
          follow
        ) ||
        !Number.isFinite(
          Date.parse(follow)
        ) ||
        new Date(follow)
          .toISOString()
          .slice(0, 10) !== follow
      )
    ) {
      return reply({}, 400);
    }

    let repId = uid;

    let repEmail = email;

    if (admin) {
      const address = text(
        b.repEmail
      );

      if (!address) {
        return reply({}, 422);
      }

      const rep = await getAuth(
        getApp("stockai-web")
      )
        .getUserByEmail(address)
        .catch(e => {
          if (
            [
              "auth/user-not-found",
              "auth/invalid-email"
            ].includes(e.code)
          ) {
            return null;
          }

          throw e;
        });

      if (
        !rep?.email ||
        !rep.emailVerified ||
        rep.disabled ||
        rep.customClaims?.role !==
          "sales"
      ) {
        return reply({}, 422);
      }

      repId = rep.uid;

      repEmail = rep.email;
    }

    const ref = create
      ? leads.doc()
      : leads.doc(id);

    const event = ref
      .collection("history")
      .doc();

    const status =
      await db.runTransaction(
        async tx => {
          const old = await tx.get(
            ref
          );

          if (
            !create &&
            (
              !old.exists ||
              (
                !admin &&
                old.get("repId") !== uid
              )
            )
          ) {
            return 403;
          }

          if (
            create
              ? old.exists
              : old.get("revision") !==
                b.revision
          ) {
            return 409;
          }

          const updated = Date.now();

          const revision = create
            ? 1
            : b.revision + 1;

          const fields = {
            name,

            contact,

            product,

            stage,

            follow,

            note,

            repId,

            repEmail,

            updated,

            revision
          };

          if (create) {
            tx.create(ref, {
              ...fields,

              created: updated
            });
          } else {
            tx.update(ref, fields);
          }

          tx.create(event, {
            actor: uid,

            repId,

            stage,

            follow,

            updated,

            revision
          });

          return 200;
        }
      );

    return reply(
      {
        ok: status === 200
      },

      status
    );
  } catch {
    return reply({}, 503);
  }
}
