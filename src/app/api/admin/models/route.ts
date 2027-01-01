import {
  identity
} from "@/lib/identity";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  configured,
  manageModel,
  modelRef
} from "@/lib/modelRegistry";

import {
  fingerprint,
  scopeKey
} from "@/lib/knowledgePrivacy";

import {
  queueTraining,
  cancelTraining
} from "@/lib/trainingJobs";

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

    const m = configured();

    if (req.method === "GET") {
      const [
        row,
        jobs
      ] = await Promise.all([
        m
          ? modelRef(
              db,
              m.id
            ).get()
          : null,

        db.collection(
          "websiteTrainingJobs"
        )
          .orderBy("at", "desc")
          .limit(20)
          .get()
      ]);

      const e =
        row?.get("evaluation");

      return reply({
        model: m
          ? {
              id: m.id,

              name: m.name,

              status:
                row?.get("status") ??
                "unregistered",

              version:
                row?.get("version") ??
                0,

              queue:
                row?.get("queue") ??
                null,

              evaluation: e
                ? {
                    passed: e.passed,

                    successes:
                      e.successes,

                    total: e.total,

                    at: e.at
                  }
                : null
            }
          : null,

        jobs: jobs.docs.map(
          d => ({
            id: d.id,

            status:
              d.get("status"),

            count:
              d.get("count"),

            at:
              d.get("at")
          })
        )
      });
    }

    const {
      id,
      action,
      version,
      confirmed,
      scope,
      items
    } = await readJson(
      req,
      20000
    );

    if (
      confirmed !== true ||
      !fingerprint(id)
    ) {
      return reply({}, 400);
    }

    if (action === "cancel") {
      await cancelTraining(
        db,
        uid,
        id
      );

      return reply({
        saved: true
      });
    }

    if (!m || m.id !== id) {
      return reply({}, 409);
    }

    const ref =
      modelRef(db, id);

    if (action === "train") {
      if (
        !Array.isArray(items) ||

        !items.length ||

        items.length > 32 ||

        items.some(
          i =>
            typeof i?.path !==
              "string" ||

            !fingerprint(i.key)
        )
      ) {
        return reply({}, 400);
      }

      scopeKey(scope);

      const row =
        await ref.get();

      if (
        row.get("status") !==
          "approved" ||

        row.get("version") !==
          version
      ) {
        return reply({}, 409);
      }

      return reply({
        job:
          await queueTraining(
            db,
            uid,
            scope,
            items
          )
      });
    }

    if (
      !Number.isSafeInteger(version) ||
      version < 0
    ) {
      return reply({}, 400);
    }

    if (action === "evaluate") {
      return await db.runTransaction(
        async tx => {
          const row =
            await tx.get(ref);

          if (
            row.get("version") !==
              version ||

            ![
              "candidate",
              "evaluated"
            ].includes(
              row.get("status")
            ) ||

            [
              "queued",
              "running"
            ].includes(
              row.get("queue")
            )
          ) {
            return reply({}, 409);
          }

          const at = Date.now();

          tx.update(
            ref,
            {
              queue: "queued",

              status: "candidate",

              evaluation: null,

              version: version + 1,

              requestedBy: uid,

              requestedAt: at
            }
          );

          tx.create(
            ref.collection(
              "history"
            ).doc(
              String(version + 1)
            ),

            {
              action,
              uid,
              at
            }
          );

          return reply({
            saved: true
          });
        }
      );
    }

    if (
      ![
        "register",
        "approve",
        "retire"
      ].includes(action)
    ) {
      return reply({}, 400);
    }

    if (
      action === "approve" &&

      [
        "queued",
        "running"
      ].includes(
        (
          await ref.get()
        ).get("queue")
      )
    ) {
      return reply({}, 409);
    }

    return reply({
      version:
        await manageModel(
          db,
          uid,
          id,
          version,
          action
        )
    });
  } catch (e) {
    return reply(
      {
        error:
          "Request unconfirmed. Refresh and check approval, consent and service readiness."
      },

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
