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

  checkAccount,

  productionAccess,

  validGrants
} from "@/lib/productionAccess";

import {
  getApp
} from "firebase-admin/app";

import {
  getAuth
} from "firebase-admin/auth";

import {
  FieldValue
} from "firebase-admin/firestore";

/* ==========================================
   STOCKAI CORE
   CUSTOMER STAFF ACCESS MANAGEMENT API
   ========================================== */

function reply(
  data: object,

  status = 200
) {
  return Response.json(
    data,

    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );
}

/* ==========================================
   MANAGE CUSTOMER STAFF PERMISSIONS
   ========================================== */

export async function POST(
  req: Request
) {
  try {
    const user =
      await identity(req);

    /* VERIFY AUTHENTICATED CUSTOMER */

    if (
      user?.role !== "customer"
    ) {
      return reply({}, 403);
    }

    const {
      db,

      uid
    } = user;

    /* ======================================
       READ OWNER MANAGEMENT INSTRUCTION
       ====================================== */

    const body = await readJson(
      req,

      8192
    );

    const {
      action,

      project,

      subject,

      version,

      grants
    } = body ?? {};

    /* VERIFY PROJECT AND STAFF IDENTITY */

    if (
      !safeId(project) ||

      !safeId(subject) ||

      subject === uid ||

      ![
        "status",

        "grant",

        "suspend"
      ].includes(action)
    ) {
      return reply({}, 400);
    }

    /* ======================================
       VERIFY PERMISSION RECORD VERSION
       ====================================== */

    if (
      action !== "status" &&

      (
        !Number.isSafeInteger(
          version
        ) ||

        version < 0 ||

        version >=
          Number.MAX_SAFE_INTEGER
      )
    ) {
      return reply({}, 400);
    }

    /* ======================================
       VERIFY EMPLOYEE FIREBASE ACCOUNT
       ====================================== */

    if (
      action === "grant"
    ) {
      /* VERIFY OWNER BEFORE ACCOUNT LOOKUP */

      await db.runTransaction(
        tx =>
          productionAccess(
            db,

            tx,

            uid,

            uid,

            project,

            "manage",

            "auth"
          )
      );

      const account = await getAuth(
        getApp("stockai-web")
      )

        .getUser(subject)

        .catch(() => null);

      /* REQUIRE VERIFIED ACTIVE ACCOUNT */

      if (
        !account ||

        account.disabled ||

        !account.emailVerified
      ) {
        return reply({}, 403);
      }
    }

    /* ======================================
       TRANSACTIONAL STAFF MANAGEMENT
       ====================================== */

    const result =
      await db.runTransaction(
        async tx => {
          /* VERIFY BUSINESS OWNER AUTHORITY */

          const {
            root,

            approved
          } = await productionAccess(
            db,

            tx,

            uid,

            uid,

            project,

            "manage",

            "auth"
          );

          /* RETRIEVE STAFF MEMBERSHIP */

          const ref = root

            .collection("members")

            .doc(subject);

          const row =
            await tx.get(ref);

          const current =
            row.exists

              ? row.get("version")

              : 0;

          /* ==================================
             VERIFY EXISTING MEMBERSHIP
             ================================== */

          if (
            row.exists &&

            (
              row.get("subject") !==
                subject ||

              row.get("owner") !==
                uid ||

              row.get("project") !==
                project ||

              row.get("role") !==
                "staff" ||

              !Number.isSafeInteger(
                current
              ) ||

              current < 1
            )
          ) {
            throw new AccessDenied();
          }

          /* ==================================
             RETURN CURRENT STAFF PERMISSIONS
             ================================== */

          if (
            action === "status"
          ) {
            return {
              state:
                "status",

              version:
                current,

              approved,

              active:
                row.get("active") ===
                  true,

              grants:
                row.get("grants") ??
                []
            };
          }

          /* PREVENT CONCURRENT OVERWRITES */

          if (
            version !== current
          ) {
            return {
              state:
                "conflict"
            };
          }

          const active =
            action === "grant";

          /* ==================================
             VALIDATE NEW ACCESS PERMISSIONS
             ================================== */

          if (active) {
            if (
              !validGrants(
                grants,

                approved
              ) ||

              !grants.length
            ) {
              return {
                state:
                  "invalid"
              };
            }

            /* VERIFY STAFF ACCOUNT STATUS */

            await checkAccount(
              db,

              tx,

              subject
            );

          } else if (
            !row.exists
          ) {
            return {
              state:
                "missing"
            };
          }

          /* ==================================
             APPLY OR REMOVE STAFF GRANTS
             ================================== */

          const next =
            active

              ? grants

              : [];

          const now =
            FieldValue.serverTimestamp();

          tx.set(
            ref,

            {
              owner:
                uid,

              project,

              subject,

              role:
                "staff",

              active,

              grants:
                next,

              version:
                current + 1,

              createdAt:
                row.get("createdAt") ??
                now,

              updatedAt:
                now
            }
          );

          /* ==================================
             RECORD PERMISSION AUDIT EVENT
             ================================== */

          tx.create(
            root

              .collection("auditEvents")

              .doc(),

            {
              actor:
                uid,

              action:
                active

                  ? "staff_granted"

                  : "staff_suspended",

              target:
                "members/" +

                subject,

              createdAt:
                now
            }
          );

          /* RETURN SUCCESSFUL OPERATION */

          return {
            state:
              active

                ? "granted"

                : "suspended",

            version:
              current + 1
          };
        }
      );

    /* ======================================
       RETURN STAFF MANAGEMENT RESULT
       ====================================== */

    return reply(
      result,

      result.state === "conflict"

        ? 409

        : result.state === "invalid"

          ? 400

          : result.state === "missing"

            ? 404

            : 200
    );

  } catch (error) {
    return reply(
      {},

      error instanceof AccessDenied

        ? 403

        : error instanceof Blocked

          ? error.status

          : 503
    );
  }
}
