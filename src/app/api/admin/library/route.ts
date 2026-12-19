import {
  identity
} from "@/lib/identity";

import {
  library
} from "@/lib/componentLibrary";

const send = (
  data: unknown,
  status = 200
) =>
  Response.json(data, {
    status,

    headers: {
      "Cache-Control":
        "private, no-store"
    }
  });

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
      return send(
        {
          error: "Owner only."
        },
        403
      );
    }

    const versions =
      u.db.collection(
        "coreLibraryVersions"
      );

    const audit =
      u.db.collection(
        "coreLibraryAudit"
      );

    if (req.method === "GET") {
      const [
        docs,
        history
      ] = await Promise.all([
        u.db.getAll(
          ...library.map(
            c => versions.doc(c.id)
          )
        ),

        audit
          .orderBy("at", "desc")
          .limit(20)
          .get()
      ]);

      return send({
        items:
          library.map(
            (c, i) => ({
              ...c,

              active:
                docs[i].get(
                  "active"
                ) === true,

              revision:
                docs[i].get(
                  "revision"
                ) ?? 0,

              uses:
                docs[i].get(
                  "uses"
                ) ?? 0
            })
          ),

        history:
          history.docs.map(
            d => d.data()
          )
      });
    }

    const b = await req
      .json()
      .catch(() => null);

    const item =
      library.find(
        c => c.id === b?.id
      );

    const note =
      typeof b?.note === "string"
        ? b.note.trim()
        : "";

    if (
      !item ||
      !Number.isSafeInteger(
        b.revision
      ) ||
      typeof b.active !== "boolean" ||
      !note ||
      note.length > 300
    ) {
      return send(
        {
          error:
            "Check version and reason."
        },
        400
      );
    }

    const ref =
      versions.doc(item.id);

    return await u.db.runTransaction(
      async tx => {
        const old =
          await tx.get(ref);

        if (
          (
            old.get("revision") ?? 0
          ) !== b.revision ||
          (
            old.get("active") === true
          ) === b.active
        ) {
          return send(
            {
              error:
                "Reload the library."
            },
            409
          );
        }

        const change = {
          id: item.id,

          path: item.path,

          active: b.active,

          revision:
            b.revision + 1,

          actor: u.uid,

          at: Date.now(),

          note
        };

        tx.set(
          ref,
          change,
          {
            merge: true
          }
        );

        tx.create(
          audit.doc(),
          change
        );

        return send({
          ok: true
        });
      }
    );
  } catch {
    return send(
      {
        error:
          "Library unavailable. Refresh before retrying."
      },
      503
    );
  }
}

export {
  handle as GET,
  handle as POST
};
