import {
  FieldValue
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  safeId
} from "@/lib/projectFinance";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  AccessDenied,
  verifiedRelease,
  featureSettings,
  productionAccess,
  switches
} from "@/lib/productionAccess";

/* ==========================================
   STOCKAI-PRO
   WEBSITE FEATURE MANAGEMENT API
   ========================================== */

function reply(
  data: object,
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

/* ==========================================
   CUSTOMER FEATURE MANAGEMENT
   ========================================== */

export async function POST(
  req: Request
) {
  try {
    const user = await identity(req);

    if (
      user?.role !== "customer"
    ) {
      throw new AccessDenied();
    }

    const {
      db,
      uid
    } = user;

    const {
      action,
      project,
      feature,
      enabled,
      version
    } = await readJson(
      req,
      4096
    );

    /* VALIDATE REQUEST */

    if (
      !safeId(project) ||

      ![
        "status",
        "set"
      ].includes(action)
    ) {
      throw new Blocked(
        "Invalid request."
      );
    }

    /* ======================================
       TRANSACTIONAL FEATURE MANAGEMENT
       ====================================== */

    const result = await db.runTransaction(
      async tx => {
        const {
          root,
          approved
        } = await productionAccess(
          db,
          tx,
          uid,
          uid,
          project,
          "settings",
          "auth"
        );

        const ref = root
          .collection("_system")
          .doc("features-v1");

        const [
          env,
          row
        ] = await tx.getAll(
          root,
          ref
        );

        const schemaId =
          env.get("schemaId");

        const state = featureSettings(
          row,
          schemaId,
          approved
        );

        /* VERIFY CURRENT LIVE WEBSITE */

        const active = !!(
          await verifiedRelease(
            db,
            tx,
            env,
            uid,
            project
          )
        );

        let next = state.enabled;

        let revision = state.version;

        /* ==================================
           CHANGE CUSTOMER FEATURE SETTINGS
           ================================== */

        if (action === "set") {
          if (
            typeof feature !== "string" ||

            !Object.hasOwn(
              switches,
              feature
            ) ||

            !state.selected.some(
              key => key === feature
            ) ||

            typeof enabled !== "boolean"
          ) {
            throw new AccessDenied();
          }

          /* PREVENT CONCURRENT OVERWRITES */

          if (
            version !== revision ||

            revision >=
              Number.MAX_SAFE_INTEGER
          ) {
            throw new Blocked(
              "Settings changed. Refresh before continuing.",
              409
            );
          }

          /* GENERATE UPDATED SETTINGS */

          next = state.selected.filter(
            key =>
              key === feature
                ? enabled
                : state.enabled.includes(key)
          );

          /* =================================
             SHOPPING CART DEPENDENCIES
             ================================= */

          if (
            feature === "shop" &&
            !enabled
          ) {
            next = next.filter(
              key => key !== "cart"
            );
          }

          if (
            next.includes("cart") &&
            !next.includes("shop")
          ) {
            throw new Blocked(
              "Enable the product catalogue first.",
              409
            );
          }

          /* SAVE FEATURE CHANGES */

          if (
            next.length !==
              state.enabled.length
          ) {
            revision++;

            const now =
              FieldValue.serverTimestamp();

            tx.set(ref, {
              schemaId,

              enabled: next,

              version: revision,

              updatedAt: now,

              updatedBy: uid
            });

            /* RECORD AUDIT HISTORY */

            tx.create(
              root
                .collection("auditEvents")
                .doc(),

              {
                actor: uid,

                action: enabled
                  ? "feature_enabled"
                  : "feature_disabled",

                target:
                  "features/" + feature,

                createdAt: now
              }
            );
          }
        }

        /* ==================================
           RETURN FEATURE REGISTER
           ================================== */

        return {
          version: revision,

          active,

          items: Object.entries(
            switches
          ).map(
            ([key, label]) => ({
              key,

              label,

              approved:
                state.selected.some(
                  item => item === key
                ),

              enabled:
                next.some(
                  item => item === key
                )
            })
          )
        };
      }
    );

    return reply(result);
  } catch (error) {
    if (error instanceof Blocked) {
      return reply(
        {
          message: error.message
        },

        error.status
      );
    }

    if (error instanceof AccessDenied) {
      return reply(
        {
          message:
            "Settings unavailable for this project or account."
        },

        403
      );
    }

    return reply(
      {
        message:
          "Could not load or save website settings."
      },

      503
    );
  }
}
