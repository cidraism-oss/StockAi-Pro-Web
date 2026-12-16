import {
  FieldValue,
  type DocumentSnapshot,
  type Query
} from "firebase-admin/firestore";

import {
  identity
} from "../../../lib/identity";

const str = (v: unknown) =>
  typeof v === "string"
    ? v.trim()
    : "";

const active = [
  "PREPARING",
  "READY",
  "ACTIVE"
];

function stamp(
  d: DocumentSnapshot
) {
  return (
    d.updateTime?.seconds +
    "." +
    d.updateTime?.nanoseconds
  );
}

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

    if (!user) {
      return reply({}, 401);
    }

    const { db, uid, role } = user;

    const admin = role === "admin";

    const b = await req
      .json()
      .catch(() => null);

    const kind = str(b?.kind);

    if (
      ![
        "tickets",
        "enquiries",
        "demos"
      ].includes(kind)
    ) {
      return reply({}, 400);
    }

    if (
      !admin &&
      (
        role !== "customer" ||
        kind !== "tickets"
      )
    ) {
      return reply({}, 403);
    }

    const ticket = kind === "tickets";

    const demo = kind === "demos";

    const collection = demo
      ? "demo_sessions"
      : "enquiries";

    function allowed(path: string) {
      const parts = path.split("/");

      if (
        parts.some(
          x =>
            !x ||
            x === "." ||
            x === ".."
        )
      ) {
        return false;
      }

      return ticket
        ? parts.length === 4 &&
          parts[0] === "customers" &&
          parts[2] === "supportTickets" &&
          (
            admin ||
            parts[1] === uid
          )
        : parts.length === 2 &&
          parts[0] === collection;
    }

    if (b.action === "list") {
      let q: Query = ticket
        ? admin
          ? db.collectionGroup(
              "supportTickets"
            )
          : db
              .collection("customers")
              .doc(uid)
              .collection("supportTickets")
        : db.collection(collection);

      q = q.orderBy(
        "createdAt",
        "desc"
      );

      if (b.after) {
        if (!allowed(str(b.after))) {
          return reply({}, 403);
        }

        const cursor = await db
          .doc(b.after)
          .get();

        if (!cursor.exists) {
          return reply({}, 409);
        }

        q = q.startAfter(cursor);
      }

      const page = await q
        .limit(21)
        .get();

      const rows = page.docs
        .slice(0, 20)
        .filter(d =>
          allowed(d.ref.path)
        )
        .map(d => {
          const v = d.data();

          return {
            path: d.ref.path,

            version: stamp(d),

            status: str(v.status),

            message: str(v.message),

            created:
              v.createdAt?.toMillis?.() ??
              null,

            ...(admin
              ? {
                  contact: [
                    str(v.fullName) ||
                      str(v.name),

                    str(v.company),

                    str(v.userEmail) ||
                      str(v.email),

                    str(v.phone),

                    str(v.appId)
                  ]
                    .filter(Boolean)
                    .join(" · "),

                  follow:
                    str(v.followUp),

                  priority:
                    str(v.priority),

                  end:
                    demo &&
                    Number.isSafeInteger(
                      v.expiresAt
                    )
                      ? v.expiresAt
                      : null
                }
              : {})
          };
        });

      return reply({
        rows,

        next:
          page.size > 20
            ? page.docs[19].ref.path
            : ""
      });
    }

    const path = str(b.path);

    if (!allowed(path)) {
      return reply({}, 403);
    }

    const ref = db.doc(path);

    const events = ref.collection(
      "serviceEvents"
    );

    if (b.action === "history") {
      const query = admin
        ? events
        : events.where(
            "action",
            "==",
            "reply"
          );

      const history = await query
        .orderBy("at", "desc")
        .limit(30)
        .get();

      return reply({
        history: history.docs.map(
          d => ({
            action:
              str(d.get("action")),

            body:
              str(d.get("body")),

            at:
              d.get("at"),

            actor: admin
              ? str(d.get("actor"))
              : ""
          })
        )
      });
    }

    if (!admin) {
      return reply({}, 403);
    }

    const body = str(b.body);

    if (
      !body ||
      body.length > 2000
    ) {
      return reply({}, 400);
    }

    const event = events.doc();

    const result =
      await db.runTransaction(
        async tx => {
          const doc = await tx.get(
            ref
          );

          if (
            !doc.exists ||
            stamp(doc) !== b.version
          ) {
            return 409;
          }

          const at = Date.now();

          const update:
            Record<string, unknown> = {
              updatedAt:
                FieldValue.serverTimestamp()
            };

          let action = str(b.action);

          if (
            action === "reply" &&
            ticket
          ) {
            update.status =
              "answered";
          } else if (
            action === "manage" &&
            ticket
          ) {
            if (
              ![
                "open",
                "in progress",
                "answered",
                "closed"
              ].includes(b.status) ||
              ![
                "normal",
                "high",
                "urgent"
              ].includes(b.priority)
            ) {
              return 400;
            }

            update.status = b.status;

            update.priority =
              b.priority;

            action =
              b.status +
              " · " +
              b.priority;
          } else if (
            action === "follow" &&
            !ticket
          ) {
            if (
              ![
                "pending",
                "contacted",
                "interested",
                "converted",
                "closed"
              ].includes(b.follow)
            ) {
              return 400;
            }

            update.followUp =
              b.follow;

            if (!demo) {
              update.status =
                b.follow;
            }

            action =
              "Follow-up · " +
              b.follow;
          } else if (
            action === "extend" &&
            demo
          ) {
            const end =
              doc.get("expiresAt");

            if (
              !active.includes(
                doc.get("status")
              ) ||
              !Number.isSafeInteger(
                end
              ) ||
              end <= at ||
              !doc.get("owner")
            ) {
              return 409;
            }

            update.expiresAt =
              end + 15 * 60000;

            action =
              "Extended 15 minutes";
          } else if (
            action === "revoke" &&
            demo
          ) {
            update.status =
              "REVOKED";

            update.handoffCode =
              FieldValue.delete();

            update.handoffExpiresAt = 0;

            update.expiresAt = at;
          } else if (
            action !== "note"
          ) {
            return 400;
          }

          tx.update(ref, update);

          tx.create(event, {
            action,

            body,

            at,

            actor: uid
          });

          return 200;
        }
      );

    return reply(
      {
        ok: result === 200
      },
      result
    );
  } catch {
    return reply({}, 503);
  }
}
