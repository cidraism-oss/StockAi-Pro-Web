import {
  identity
} from "@/lib/identity";

import {
  readJson,
  Blocked
} from "@/lib/uploadShield";

import {
  configured
} from "@/lib/domainsRegistrar";

import {
  hostname
} from "@/lib/websiteDomain";

import {
  readiness
} from "@/lib/registrarReadiness";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   DOMAIN REGISTRATION PREFLIGHT
   ========================================== */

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

/* ==========================================
   VERIFY REGISTRATION READINESS
   ========================================== */

export async function POST(
  req: Request
) {
  try {
    const u = await identity(req);

    if (
      u?.role !== "customer"
    ) {
      return reply(
        {
          error:
            "Customer sign-in required."
        },
        403
      );
    }

    const {
      job
    } = await readJson(
      req,
      1024
    );

    if (
      typeof job !== "string" ||

      !/^brief-[a-f0-9]{64}$/.test(job)
    ) {
      return reply(
        {
          error: "Invalid job."
        },
        400
      );
    }

    const {
      db,
      uid
    } = u;

    return reply(
      await db.runTransaction(
        async tx => {
          /* ================================
             LOAD DOMAIN REGISTRATION
             ================================ */

          const row = await tx.get(
            db.doc(
              "coreDomainRegistrations/" +
              job
            )
          );

          if (
            row.get("owner") !== uid
          ) {
            throw new Blocked(
              "Registration unavailable.",
              404
            );
          }

          const host = hostname(
            row.get("registration.host")
          );

          /* ================================
             LOAD COMMERCIAL RECORDS
             ================================ */

          const [
            a,
            p,
            s,
            f,
            e,
            c
          ] = await tx.getAll(
            db.doc(
              "coreAgreements/" + job
            ),

            db.doc(
              "coreWebsitePayments/" + job
            ),

            db.doc(
              "settings/domainRegistrar"
            ),

            db.doc(
              "settings/platform"
            ),

            db.doc(
              "settings/coreEngines"
            ),

            db.doc(
              "coreDomainClaims/" + host
            )
          );

          /* ================================
             CHECK SERVICE AVAILABILITY
             ================================ */

          const online =
            configured() &&

            f.exists &&

            f.get("maintenance") !== true &&

            e.get("core") === true &&

            e.get("website") === true;

          /* ================================
             CALCULATE REGISTRATION STATUS
             ================================ */

          const status = readiness(
            uid,

            job,

            row.data()!,

            a.data() ?? {},

            p.data() ?? {},

            s.get("config"),

            online,

            c.exists
          );

          return {
            job,
            host,
            status
          };
        }
      )
    );
  } catch (e) {
    if (e instanceof Blocked) {
      return reply(
        {
          error: e.message
        },
        e.status
      );
    }

    return reply(
      {
        error:
          "Unable to confirm registration."
      },
      503
    );
  }
}
