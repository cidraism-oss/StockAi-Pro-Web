import {
  FieldPath
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  valid
} from "@/lib/productLinks";

const send = (
  data: object,

  status = 200
) =>
  Response.json(
    data,

    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );

async function handle(
  req: Request
) {
  try {
    const u =
      await identity(req);

    if (
      u?.role !== "admin" ||

      !process.env.STOCKAI_OWNER_UID ||

      u.uid !==
        process.env.STOCKAI_OWNER_UID
    ) {
      return send({}, 403);
    }

    const links =
      u.db.collection(
        "coreProductLinks"
      );

    if (req.method === "GET") {
      const cursor =
        new URL(req.url)
          .searchParams.get("after");

      if (
        cursor &&
        !valid(cursor)
      ) {
        return send({}, 400);
      }

      const query =
        links.orderBy(
          FieldPath.documentId()
        );

      const page =
        await (
          cursor

            ? query.startAfter(
                cursor
              )

            : query
        )
          .limit(26)
          .get();

      const items =
        page.docs
          .slice(0, 25)
          .map(
            d => {
              const {
                project,
                mode,
                version,
                protocol,
                paused,
                keyHash,
                updated,
                lastContact,
                throttled
              } = d.data();

              return {
                id: d.id,

                project,

                mode,

                version,

                protocol,

                paused,

                issued:
                  valid(keyHash),

                lastContact:
                  lastContact ?? null,

                throttled:
                  throttled ?? null,

                updated
              };
            }
          );

      return send({
        items,

        next:
          page.size > 25

            ? items[24].id

            : ""
      });
    }

    const b =
      await req.json()
        .catch(() => null);

    const reason =
      typeof b?.reason === "string"

        ? b.reason.trim()

        : "";

    if (
      !valid(b?.id) ||

      !Number.isSafeInteger(
        b.version
      ) ||

      !reason ||

      reason.length > 500 ||

      ![
        "pause",
        "resume",
        "revoke"
      ].includes(b.action)
    ) {
      return send({}, 400);
    }

    const ref =
      links.doc(b.id);

    const done =
      await u.db.runTransaction(
        async tx => {
          const old =
            await tx.get(ref);

          if (
            !old.exists ||

            old.get("version") !==
              b.version
          ) {
            return false;
          }

          const version =
            b.version + 1;

          const at =
            Date.now();

          tx.update(
            ref,

            {
              version,

              updated:
                at,

              paused:
                b.action !== "resume",

              ...(
                b.action === "revoke"

                  ? {
                      keyHash: null
                    }

                  : {}
              )
            }
          );

          tx.create(
            ref.collection(
              "events"
            ).doc(
              String(version)
            ),

            {
              action:
                b.action,

              reason,

              actor:
                u.uid,

              at
            }
          );

          return true;
        }
      );

    return done

      ? send({
          ok: true
        })

      : send(
          {
            error:
              "Connection changed. Refresh."
          },

          409
        );
  } catch {
    return send(
      {
        error:
          "Connections unavailable."
      },

      503
    );
  }
}

export {
  handle as GET,

  handle as POST
};
