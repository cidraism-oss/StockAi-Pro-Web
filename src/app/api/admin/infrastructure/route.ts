import {
  identity
} from "@/lib/identity";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  change,
  infrastructure,
  isService
} from "@/lib/infrastructure";

import {
  readiness
} from "@/lib/infrastructureChecks";

import {
  audit,
  history,
  isReason
} from "@/lib/infrastructureAudit";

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
    const user = await identity(req);

    if (
      user?.role !== "admin" ||

      !process.env.STOCKAI_OWNER_UID ||

      user.uid !==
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
    } = user;

    const ref = db.doc(
      "settings/coreEngines"
    );

    if (req.method === "GET") {
      const state =
        await db.runTransaction(
          async tx => {
            const current =
              infrastructure(
                (
                  await tx.get(ref)
                ).data()
              );

            return {
              ...current,

              services:
                await readiness(
                  db,
                  tx,
                  current
                )
            };
          }
        );

      return reply({
        ...state,

        history:
          await history(db)
      });
    }

    const body =
      await readJson(req, 4096);

    const {
      service,
      enabled,
      version,
      reason,
      confirmed,
      impact
    } = body;

    if (
      Object.keys(body).some(
        k =>
          ![
            "service",
            "enabled",
            "version",
            "reason",
            "confirmed",
            "impact"
          ].includes(k)
      ) ||

      !isService(service) ||

      typeof enabled !== "boolean" ||

      !Number.isSafeInteger(version) ||

      version < 0 ||

      !isReason(reason) ||

      confirmed !== true ||

      !Array.isArray(impact) ||

      !impact.every(isService)
    ) {
      return reply(
        {
          error:
            "Invalid change request."
        },
        400
      );
    }

    return await db.runTransaction(
      async tx => {
        const current =
          infrastructure(
            (
              await tx.get(ref)
            ).data()
          );

        if (
          current.version !== version
        ) {
          return reply(
            {
              error:
                "Settings changed. Refresh first."
            },
            409
          );
        }

        const {
          after,
          changed,
          patch
        } = change(
          current,
          service,
          enabled
        );

        if (
          !changed.length ||

          impact.length !==
            changed.length ||

          !changed.every(
            s => impact.includes(s)
          )
        ) {
          return reply(
            {
              error:
                "Confirm the affected services.",

              changed
            },
            409
          );
        }

        if (enabled) {
          const rows =
            await readiness(
              db,
              tx,
              current
            );

          if (
            !rows.find(
              r =>
                r.service === service
            )?.ready
          ) {
            return reply(
              {
                error:
                  "Check configuration, dependencies and recent readiness tests."
              },
              409
            );
          }
        }

        tx.set(
          ref,
          patch,
          {
            merge: true
          }
        );

        audit(
          db,
          tx,
          uid,
          service,
          reason,
          current,
          after
        );

        return reply({
          ...after,
          changed
        });
      }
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
