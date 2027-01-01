import {
  FieldPath
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  manageWorker,
  validWorker,
  workerRecord,
  validHash,
  validLimit
} from "@/lib/workerRegistry";

import {
  capacity
} from "@/lib/workerCapacity";

export const runtime = "nodejs";

const reply = (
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
    const u = await identity(req);

    if (
      u?.role !== "admin" ||

      !process.env.STOCKAI_OWNER_UID ||

      u.uid !==
        process.env.STOCKAI_OWNER_UID ||

      (
        req.headers.has(
          "sec-fetch-site"
        ) &&

        req.headers.get(
          "sec-fetch-site"
        ) !== "same-origin"
      )
    ) {
      return reply({}, 403);
    }

    const {
      db,
      uid
    } = u;

    if (req.method === "GET") {
      const after =
        new URL(
          req.url
        ).searchParams.get("after");

      if (
        after &&
        !validWorker(after)
      ) {
        return reply({}, 400);
      }

      const q = db
        .collection(
          "websiteWorkers"
        )
        .orderBy(
          FieldPath.documentId()
        );

      const [
        page,
        cfg,
        events
      ] = await Promise.all([
        (
          after
            ? q.startAfter(after)
            : q
        ).limit(26).get(),

        db.doc(
          "settings/coreEngines"
        ).get(),

        db.collection(
          "websiteWorkerAudit"
        )
          .orderBy("at", "desc")
          .limit(20)
          .get()
      ]);

      return reply({
        enabled:
          cfg.get(
            "websiteWorkerPool"
          ) === true,

        next:
          page.size > 25
            ? page.docs[24].id
            : "",

        workers:
          page.docs
            .slice(0, 25)
            .map(d => {
              const w =
                workerRecord(
                  d.id,
                  d.data()
                );

              return {
                id: w.id,

                version: w.version,

                mode: w.mode,

                state: w.state,

                image: w.image,

                limit: w.limit,

                reported:
                  w.capacity,

                seen: w.seen,

                ...capacity(w)
              };
            }),

        history:
          events.docs.map(
            d => {
              const {
                id,
                by,
                at,
                action,
                state,
                version,
                limit
              } = d.data();

              return {
                id,

                by,

                at,

                action,

                state,

                version,

                limit
              };
            }
          )
      });
    }

    const b = await readJson(
      req,
      4096
    );

    const {
      action,
      id,
      version,
      mode,
      image,
      limit,
      confirmed
    } = b;

    const extra =
      action === "register"
        ? [
            "mode",
            "image",
            "limit"
          ]

        : action === "resize"
          ? [
              "limit"
            ]

          : [];

    if (
      confirmed !== true ||

      !validWorker(id) ||

      !Number.isSafeInteger(version) ||

      version < 0 ||

      ![
        "register",
        "enable",
        "drain",
        "resize",
        "rotate",
        "revoke"
      ].includes(action) ||

      Object.keys(b).some(
        k =>
          ![
            "id",
            "action",
            "version",
            "confirmed",

            ...extra
          ].includes(k)
      ) ||

      (
        extra.length &&
        !validLimit(limit)
      ) ||

      (
        action === "register" &&

        (
          version !== 0 ||

          ![
            "live",
            "test"
          ].includes(mode) ||

          !validHash(image)
        )
      )
    ) {
      return reply({}, 400);
    }

    const saved =
      await manageWorker(
        db,

        uid,

        {
          action,

          id,

          version,

          mode,

          image,

          limit
        }
      );

    return saved
      ? reply(saved)

      : reply(
          {
            error:
              "Worker changed or transition unavailable. Refresh first."
          },

          409
        );
  } catch (e) {
    return reply(
      {},

      e instanceof Blocked
        ? e.status
        : 503
    );
  }
}

export {
  handle as GET,
  handle as POST
};
