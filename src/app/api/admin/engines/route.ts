import {
  AggregateField
} from "firebase-admin/firestore";

import {
  identity
} from "../../../../lib/identity";

import {
  engines,
  validId
} from "../../../../lib/engineQueue";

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

async function handle(req: Request) {
  try {
    const admin = await identity(req);

    if (admin?.role !== "admin") {
      return reply({}, 403);
    }

    const { db, uid } = admin;

    const config = db.doc(
      "settings/coreEngines"
    );

    const jobs = db.collection(
      "coreBuildJobs"
    );

    const audit = db.collection(
      "engineAudit"
    );

    const states = [
      "queued",
      "running",
      "held",
      "failed",
      "completed"
    ];

    if (req.method === "GET") {
      const params = new URL(
        req.url
      ).searchParams;

      const status =
        params.get("status");

      if (
        status &&
        !states.includes(status)
      ) {
        return reply({}, 400);
      }

      const legacy = db.collection(
        "appBuilderJobs"
      );

      const query = status
        ? jobs.where(
            "status",
            "==",
            status
          )
        : jobs;

      const [
        settings,
        page,
        counts,
        usage,
        events,
        planning
      ] = await Promise.all([
        config.get(),

        query
          .orderBy(
            "updated",
            "desc"
          )
          .limit(40)
          .get(),

        Promise.all(
          states.map(
            async s => [
              s,

              (
                await jobs
                  .where(
                    "status",
                    "==",
                    s
                  )
                  .count()
                  .get()
              ).data().count
            ]
          )
        ),

        jobs
          .aggregate({
            tokens:
              AggregateField.sum(
                "tokens"
              ),

            cost:
              AggregateField.sum(
                "costCents"
              )
          })
          .get(),

        audit
          .orderBy("at", "desc")
          .limit(15)
          .get(),

        Promise.all(
          [
            "queued",
            "completed"
          ].map(
            async s =>
              (
                await legacy
                  .where(
                    "status",
                    "==",
                    s
                  )
                  .count()
                  .get()
              ).data().count
          )
        )
      ]);

      return reply({
        flags: Object.fromEntries(
          engines.map(k => [
            k,
            settings.get(k) === true
          ])
        ),

        counts:
          Object.fromEntries(counts),

        usage:
          usage.data(),

        planning,

        rows: page.docs.map(doc => {
          const {
            engine,
            status,
            progress,
            stage,
            attempts,
            tokens,
            costCents,
            updated,
            retryable
          } = doc.data();

          return {
            id: doc.id,

            engine,

            status,

            progress,

            stage,

            attempts,

            tokens,

            costCents,

            updated,

            retryable
          };
        }),

        events: events.docs.map(
          doc => doc.data()
        )
      });
    }

    const b = await req
      .json()
      .catch(() => null);

    if (
      !b ||
      typeof b.reason !== "string" ||
      !b.reason.trim() ||
      b.reason.length > 500
    ) {
      return reply({}, 400);
    }

    const event = audit.doc();

    const result =
      await db.runTransaction(
        async tx => {
          const at = Date.now();

          const entry = {
            actor: uid,

            at,

            reason:
              b.reason.trim(),

            action: b.action
          };

          if (
            b.action === "enable" ||
            b.action === "pause"
          ) {
            if (
              !engines.includes(
                b.engine
              )
            ) {
              return 400;
            }

            const was = (
              await tx.get(config)
            ).get(b.engine) === true;

            const next =
              b.action === "enable";

            if (was === next) {
              return 409;
            }

            tx.set(
              config,

              {
                [b.engine]: next
              },

              {
                merge: true
              }
            );

            tx.create(event, {
              ...entry,

              target: b.engine
            });

            return 200;
          }

          if (
            typeof b.id !== "string" ||
            !validId(b.id)
          ) {
            return 400;
          }

          const ref = jobs.doc(b.id);

          const job = await tx.get(
            ref
          );

          const state =
            job.get("status");

          if (
            !job.exists ||
            job.get("updated") !==
              b.updated
          ) {
            return 409;
          }

          const hold =
            b.action === "hold" &&
            state === "queued";

          const release =
            b.action === "release" &&
            state === "held";

          const retry =
            b.action === "retry" &&
            state === "failed" &&
            job.get("retryable") ===
              true;

          if (
            !hold &&
            !release &&
            !retry
          ) {
            return 409;
          }

          tx.update(ref, {
            status: hold
              ? "held"
              : "queued",

            stage: hold
              ? "Held"
              : "Waiting",

            updated: at,

            retryable: false,

            progress: 0
          });

          tx.create(event, {
            ...entry,

            target: b.id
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

export {
  handle as GET,
  handle as POST
};
