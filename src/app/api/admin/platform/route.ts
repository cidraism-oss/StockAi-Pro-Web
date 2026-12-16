import {
  identity
} from "../../../../lib/identity";

import {
  flags,
  keys
} from "../../../../lib/platform";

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

async function handle(
  req: Request
) {
  try {
    const admin = await identity(req);

    if (admin?.role !== "admin") {
      return reply({}, 403);
    }

    const { db, uid } = admin;

    const owner =
      uid === process.env.STOCKAI_OWNER_UID;

    const settings = db.doc(
      "settings/platform"
    );

    const audit = db.collection(
      "platformAudit"
    );

    if (req.method === "GET") {
      const doc = await settings.get();

      const pages =
        await Promise.allSettled([
          audit
            .orderBy("at", "desc")
            .limit(20)
            .get(),

          db
            .collection(
              "coreQuoteAudit"
            )
            .orderBy("at", "desc")
            .limit(10)
            .get(),

          db
            .collection(
              "engineAudit"
            )
            .orderBy("at", "desc")
            .limit(10)
            .get(),

          db
            .collection(
              "catalogueAudit"
            )
            .orderBy(
              "createdAt",
              "desc"
            )
            .limit(10)
            .get(),

          db
            .collectionGroup(
              "adminEvents"
            )
            .orderBy("at", "desc")
            .limit(10)
            .get(),

          db
            .collectionGroup(
              "serviceEvents"
            )
            .orderBy("at", "desc")
            .limit(10)
            .get()
        ]);

      const events = pages
        .flatMap((page, i) =>
          page.status === "rejected"
            ? []
            : page.value.docs.map(d => {
                const v = d.data();

                return {
                  source: [
                    "Platform",
                    "Quotes",
                    "Engines",
                    "Products",
                    "Customers",
                    "Support"
                  ][i],

                  at:
                    v.at ??
                    v.createdAt?.toMillis?.() ??
                    0,

                  actor:
                    String(
                      v.actor ?? ""
                    ),

                  action:
                    String(
                      v.action ?? ""
                    ),

                  target:
                    String(
                      v.target ??
                      v.id ??
                      d.ref.parent.parent?.id ??
                      ""
                    ),

                  detail:
                    i === 0
                      ? String(
                          v.detail ?? ""
                        )
                      : ""
                };
              })
        )
        .sort(
          (a, b) => b.at - a.at
        );

      return reply({
        partial: pages.some(
          p => p.status === "rejected"
        ),

        owner,

        settings:
          flags(doc.data()),

        revision:
          doc.get("revision") ?? 0,

        events
      });
    }

    const b = await req
      .json()
      .catch(() => null);

    if (
      !b ||
      typeof b.reason !== "string" ||
      !b.reason.trim() ||
      b.reason.length > 500 ||
      keys.some(
        k =>
          typeof b.settings?.[k] !==
          "boolean"
      )
    ) {
      return reply({}, 400);
    }

    const next = flags(b.settings);

    const event = audit.doc();

    const status =
      await db.runTransaction(
        async tx => {
          const doc = await tx.get(
            settings
          );

          const before = flags(
            doc.data()
          );

          if (
            !owner &&
            (
              before.ownerOnly ||
              next.ownerOnly
            )
          ) {
            return 403;
          }

          const revision =
            doc.get("revision") ?? 0;

          if (revision !== b.revision) {
            return 409;
          }

          const changed = keys.filter(
            k => before[k] !== next[k]
          );

          if (!changed.length) {
            return 400;
          }

          tx.set(
            settings,

            {
              ...next,

              revision:
                revision + 1
            },

            {
              merge: true
            }
          );

          tx.create(event, {
            at: Date.now(),

            actor: uid,

            action:
              "Settings changed",

            before,

            after: next,

            detail:
              changed
                .map(
                  k =>
                    k +
                    " " +
                    (
                      next[k]
                        ? "on"
                        : "off"
                    )
                )
                .join(", ") +
              " · " +
              b.reason.trim()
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

export {
  handle as GET,
  handle as POST
};
