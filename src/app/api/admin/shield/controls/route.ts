import {
  identity
} from "@/lib/identity";

import {
  defaults,

  validLimits
} from "@/lib/shieldIncidents";

import {
  readJson,

  Blocked
} from "@/lib/uploadShield";

const send = (
  body: unknown,

  status = 200
) =>
  Response.json(body, {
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
    const user =
      await identity(req);

    if (
      user?.role !== "admin" ||

      !process.env.STOCKAI_OWNER_UID ||

      user.uid !==
        process.env.STOCKAI_OWNER_UID
    ) {
      return send({}, 403);
    }

    const {
      db,

      uid
    } = user;

    const config = db.doc(
      "settings/shieldMonitoring"
    );

    const audit = db.collection(
      "shieldSettingsAudit"
    );

    // Save owner-approved monitoring
    // configuration changes.

    if (req.method === "POST") {
      const body = await readJson(
        req,

        8000
      );

      const reason =
        typeof body.reason === "string"

          ? body.reason.trim()

          : "";

      if (
        !validLimits(body.limits) ||

        !Number.isSafeInteger(
          body.version
        ) ||

        body.version < 0 ||

        !reason ||

        reason.length > 500
      ) {
        return send({}, 400);
      }

      const event = audit.doc();

      const saved =
        await db.runTransaction(
          async tx => {
            const old =
              await tx.get(config);

            const version =
              old.exists
                ? old.get("version")
                : 0;

            const before =
              old.exists
                ? old.get("limits")
                : defaults;

            if (
              version !== body.version ||

              !Number.isSafeInteger(
                version + 1
              ) ||

              !validLimits(before)
            ) {
              return false;
            }

            const change = {
              version: version + 1,

              limits: body.limits,

              by: uid,

              at: Date.now()
            };

            tx.set(
              config,

              change
            );

            tx.create(
              event,

              {
                ...change,

                before,

                reason
              }
            );

            return true;
          }
        );

      return send(
        {
          saved
        },

        saved ? 200 : 409
      );
    }

    // Retrieve monitoring and security
    // information for the control centre.

    const now = Date.now();

    const [
      settings,

      health,

      holds,

      blocked,

      uploads,

      changes,

      incidents
    ] = await Promise.all([
      config.get(),

      db.doc(
        "shieldHealth/monitor"
      ).get(),

      db.collection(
        "shieldRestrictions"
      )
        .where(
          "until",
          ">",
          now
        )
        .orderBy("until")
        .limit(51)
        .get(),

      db.collection(
        "shieldQuarantine"
      )
        .orderBy("at", "desc")
        .limit(30)
        .get(),

      db.collection(
        "shieldUploadEvents"
      )
        .orderBy("at", "desc")
        .limit(30)
        .get(),

      audit
        .orderBy("at", "desc")
        .limit(20)
        .get(),

      db.collection(
        "shieldIncidents"
      )
        .orderBy("last", "desc")
        .limit(100)
        .get()
    ]);

    const limits = settings.exists

      ? settings.get("limits")

      : defaults;

    if (!validLimits(limits)) {
      return send({}, 503);
    }

    const pending =
      incidents.docs.filter(
        document =>
          ![
            "resolved",

            "false-positive"
          ].includes(
            document.get("status")
          ) ||

          document.get("last") >
            document.get(
              "reviewedThrough"
            )
      );

    const events = (
      page: typeof blocked
    ) =>
      page.docs.map(
        document => ({
          at:
            document.get("at"),

          actor:
            document.get("actor"),

          area:
            document.get("area"),

          decision:
            document.get("decision"),

          reason:
            document.get("reason"),

          digest:
            document.get("digest")
        })
      );

    return send({
      limits,

      version:
        settings.get("version") ?? 0,

      health:
        health.exists

          ? {
              at:
                health.get("at"),

              errors:
                health.get("errors"),

              warnings:
                health.get("warnings")
            }

          : null,

      total:
        incidents.size,

      pending:
        pending.length,

      high:
        pending.filter(
          document =>
            document.get("level") ===
              "High"
        ).length,

      more:
        holds.size > 50,

      holds:
        holds.docs
          .slice(0, 50)
          .map(
            document => ({
              actor:
                document.id,

              until:
                document.get("until"),

              incident:
                document.get("incident")
            })
          ),

      blocked:
        events(blocked),

      uploads:
        events(uploads),

      changes:
        changes.docs.map(
          document =>
            document.data()
        )
    });
  } catch (error) {
    return send(
      {},

      error instanceof Blocked

        ? error.status

        : 503
    );
  }
}

export {
  handle as GET,

  handle as POST
};
