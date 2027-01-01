import {
  identity
} from "@/lib/identity";

import {
  readJson,
  Blocked
} from "@/lib/uploadShield";

import {
  boundary,
  kinds,
  type Kind
} from "@/lib/executiveReports";

export const runtime =
  "nodejs";

export const dynamic =
  "force-dynamic";

/* ==========================================
   STOCKAI-PRO EXECUTIVE REPORT ADMIN API
   ========================================== */

const reply = (
  body: object,
  status = 200
) =>
  Response.json(
    body,

    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );

/* ==========================================
   OWNER-ONLY REPORTING CONTROLS
   ========================================== */

async function handle(
  req: Request,
  save: boolean
) {
  try {
    const u = await identity(req);

    /* Verify Super Admin ownership. */

    if (
      u?.role !== "admin" ||

      u.uid !==
        process.env.STOCKAI_OWNER_UID
    ) {
      return reply(
        {},
        403
      );
    }

    const ref = u.db.doc(
      "settings/executiveReports"
    );

    /* ======================================
       READ REPORT HISTORY AND CONFIGURATION
       ====================================== */

    if (!save) {
      const [
        cfg,
        rows
      ] = await Promise.all([
        ref.get(),

        u.db
          .collection(
            "coreExecutiveReports"
          )
          .orderBy(
            "report.end",
            "desc"
          )
          .limit(30)
          .get()
      ]);

      return reply({
        next:
          cfg.get("next") ?? {},

        email:
          cfg.get("email") === true,

        reports:
          rows.docs.map(
            d => ({
              report:
                d.get("report"),

              state:
                d.get("state")
            })
          )
      });
    }

    /* ======================================
       VALIDATE REQUESTED CONFIGURATION
       ====================================== */

    const {
      enabled,
      email,
      confirm
    } = await readJson(
      req,
      1024
    );

    if (
      confirm !== true ||

      typeof email !== "boolean" ||

      !Array.isArray(enabled) ||

      enabled.length > 4 ||

      enabled.some(
        k => !kinds.includes(k)
      )
    ) {
      return reply(
        {},
        400
      );
    }

    /* ======================================
       SAVE REPORTING PREFERENCES
       ====================================== */

    await u.db.runTransaction(
      async tx => {
        const old =
          await tx.get(ref);

        const now =
          Date.now();

        const next:
          Partial<Record<Kind, number>> = {};

        /*
           Preserve existing reporting
           positions where possible.
        */

        for (const k of kinds) {
          if (enabled.includes(k)) {
            next[k] =
              old.get(
                "next." + k
              ) ??

              boundary(
                k,
                now - 60000
              );
          }
        }

        tx.set(
          ref,

          {
            next,

            email,

            updated:
              now,

            owner:
              u.uid
          }
        );
      }
    );

    return reply({
      saved: true
    });
  } catch (e) {
    return reply(
      {},

      e instanceof Blocked
        ? e.status
        : 503
    );
  }
}

/* ==========================================
   READ REPORTS
   ========================================== */

export function GET(
  req: Request
) {
  return handle(
    req,
    false
  );
}

/* ==========================================
   UPDATE REPORTING PREFERENCES
   ========================================== */

export function POST(
  req: Request
) {
  return handle(
    req,
    true
  );
}
