import {
  FieldPath
} from "firebase-admin/firestore";

import {
  identity
} from "../../../lib/identity";

import {
  flags
} from "../../../lib/platform";

const text = (v: unknown) =>
  typeof v === "string"
    ? v.trim()
    : "";

const valid = (s: string) =>
  !!s &&
  s.length <= 128 &&
  !s.includes("/") &&
  !/^\.{1,2}$/.test(s);

const types = [
  "Retail",
  "Reseller",
  "Consultant",
  "Distributor",
  "Other"
];

function reply(
  body: unknown,
  status = 200
) {
  return Response.json(body, {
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

    if (!user) {
      return reply({}, 401);
    }

    const {
      uid,
      db,
      role,
      email
    } = user;

    const admin = role === "admin";

    if (
      !admin &&
      ![
        "customer",
        "partner"
      ].includes(role)
    ) {
      return reply({}, 403);
    }

    const b = await req
      .json()
      .catch(() => null);

    if (!b || !valid(uid)) {
      return reply({}, 400);
    }

    const settings = db.doc(
      "settings/platform"
    );

    const partners = db.collection(
      "partners"
    );

    if (b.action === "list") {
      if (!admin) {
        return reply({}, 403);
      }

      let q = partners
        .where(
          "programme",
          "==",
          "web-v1"
        )
        .orderBy(
          FieldPath.documentId()
        );

      if (b.after) {
        if (!valid(text(b.after))) {
          return reply({}, 400);
        }

        q = q.startAfter(b.after);
      }

      const page = await q
        .limit(21)
        .get();

      return reply({
        admin,

        items: page.docs
          .slice(0, 20)
          .map(d => ({
            id: d.id,

            company:
              d.get("company"),

            status:
              d.get("status"),

            email:
              d.get("email")
          })),

        next:
          page.size > 20
            ? page.docs[19].id
            : ""
      });
    }

    if (
      !admin &&
      b.id &&
      b.id !== uid
    ) {
      return reply({}, 403);
    }

    const id = admin
      ? text(b.id)
      : uid;

    if (
      admin &&
      b.action === "open" &&
      !id
    ) {
      return reply({
        admin
      });
    }

    if (!valid(id)) {
      return reply({}, 400);
    }

    const ref = partners.doc(id);

    const outlets = ref.collection(
      "outlets"
    );

    if (b.action === "open") {
      if (
        !admin &&
        flags(
          (
            await settings.get()
          ).data()
        ).maintenance
      ) {
        return reply({}, 503);
      }

      const p = (
        await ref.get()
      ).data();

      if (!p) {
        return admin
          ? reply({}, 404)
          : reply({
              admin,
              email
            });
      }

      if (
        p.programme !== "web-v1" ||
        p.ownerUid !== id
      ) {
        return reply({}, 409);
      }

      const {
        company,
        name,
        phone,
        country,
        type,
        reason,
        status,
        tier,
        revision
      } = p;

      const stores =
        admin ||
        status === "active"
          ? (
              await outlets
                .orderBy("name")
                .get()
            ).docs.map(d => ({
              id: d.id,

              name:
                d.get("name"),

              location:
                d.get("location"),

              active:
                d.get("active")
            }))
          : [];

      return reply({
        admin,

        email: p.email,

        profile: {
          id,

          company,

          name,

          phone,

          country,

          type,

          reason,

          status,

          tier,

          revision,

          stores
        }
      });
    }

    const event = ref
      .collection("partnerAudit")
      .doc();

    const status =
      await db.runTransaction(
        async tx => {
          const [
            saved,
            config
          ] = await tx.getAll(
            ref,
            settings
          );

          const p = saved.data();

          const controls = flags(
            config.data()
          );

          const at = Date.now();

          if (
            !admin &&
            controls.maintenance
          ) {
            return 503;
          }

          if (b.action === "apply") {
            if (
              admin ||
              controls.onboardingPaused
            ) {
              return 403;
            }

            if (saved.exists) {
              return 409;
            }

            const company = text(
              b.company
            );

            const name = text(
              b.name
            );

            const phone = text(
              b.phone
            );

            const country = text(
              b.country
            );

            const type = text(
              b.type
            );

            const reason = text(
              b.reason
            );

            if (
              !company ||
              company.length > 150 ||
              !name ||
              name.length > 100 ||
              !phone ||
              phone.length > 32 ||
              !country ||
              country.length > 80 ||
              !types.includes(type) ||
              !reason ||
              reason.length > 1500
            ) {
              return 400;
            }

            tx.create(ref, {
              programme: "web-v1",

              ownerUid: uid,

              email,

              company,

              name,

              phone,

              country,

              type,

              reason,

              tier: "Bronze",

              status: "pending",

              revision: 1,

              createdAt: at,

              updatedAt: at
            });

            tx.create(event, {
              actor: uid,

              action: "apply",

              at
            });

            return 200;
          }

          if (
            !p ||
            p.programme !== "web-v1" ||
            p.ownerUid !== id ||
            p.revision !== b.revision
          ) {
            return 409;
          }

          const note = text(b.note);

          const patch = {
            revision:
              p.revision + 1,

            updatedAt: at
          };

          if (admin) {
            if (
              id === uid ||
              !note ||
              note.length > 500
            ) {
              return 400;
            }

            const next =
              b.action === "approve" &&
              p.status === "pending"
                ? "active"
                : b.action === "reject" &&
                  p.status === "pending"
                  ? "rejected"
                  : b.action === "suspend" &&
                    p.status === "active"
                    ? "suspended"
                    : b.action === "restore" &&
                      p.status === "suspended"
                      ? "active"
                      : "";

            if (!next) {
              return 409;
            }

            tx.update(ref, {
              ...patch,

              status: next
            });

            tx.create(event, {
              actor: uid,

              action: b.action,

              at,

              note,

              previous: p.status,

              next
            });
          } else {
            if (
              p.status !== "active"
            ) {
              return 403;
            }

            const add =
              b.action === "add";

            if (
              !add &&
              (
                b.action !== "toggle" ||
                !/^[a-zA-Z0-9]{20}$/.test(
                  text(b.store)
                )
              )
            ) {
              return 400;
            }

            const outlet = add
              ? outlets.doc()
              : outlets.doc(b.store);

            if (add) {
              const name = text(
                b.storeName
              );

              const location = text(
                b.location
              );

              if (
                !name ||
                name.length > 120 ||
                !location ||
                location.length > 200
              ) {
                return 400;
              }

              tx.create(outlet, {
                name,

                location,

                active: true,

                createdAt: at
              });
            } else {
              const old = await tx.get(
                outlet
              );

              if (!old.exists) {
                return 404;
              }

              tx.update(outlet, {
                active:
                  !old.get("active")
              });
            }

            tx.update(ref, patch);

            tx.create(event, {
              actor: uid,

              action: b.action,

              store: outlet.id,

              at
            });
          }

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
