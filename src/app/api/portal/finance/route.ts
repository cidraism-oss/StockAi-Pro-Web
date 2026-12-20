import {
  identity
} from "@/lib/identity";

import {
  environment,

  normalise,

  safeId
} from "@/lib/projectFinance";

import {
  readJson,

  Blocked
} from "@/lib/uploadShield";

export const runtime = "nodejs";

const send = (
  data: unknown,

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

export async function POST(
  req: Request
) {
  try {
    const user =
      await identity(req);

    if (
      user?.role !== "customer" ||

      !safeId(user.uid)
    ) {
      return send(
        {
          error: "Customer only"
        },

        403
      );
    }

    const body = await readJson(
      req,

      16000
    );

    const id = body.project;

    if (
      !safeId(id) ||

      ![
        "load",

        "save"
      ].includes(body.action)
    ) {
      return send(
        {
          error: "Invalid request"
        },

        400
      );
    }

    const {
      uid,

      db
    } = user;

    const customer = db.collection(
      "customers"
    ).doc(uid);

    const plan = customer.collection(
      "financePlans"
    ).doc(id);

    const result =
      await db.runTransaction(
        async tx => {
          const [
            profile,

            account,

            project,

            saved
          ] = await tx.getAll(
            customer,

            db.collection(
              "users"
            ).doc(uid),

            db.collection(
              "appBuilderPurchases"
            ).doc(id),

            plan
          );

          // Verify customer and project
          // ownership before any access.

          if (
            !profile.exists ||

            account.get("role") !==
              "customer" ||

            !project.exists ||

            project.get("ownerUid") !== uid
          ) {
            return {
              error:
                "Project unavailable",

              status: 403
            };
          }

          const mode = environment(
            project.get("mode"),

            project.get("status")
          );

          // Prevent ambiguous or conflicting
          // financial environments.

          if (
            mode === "unconfirmed" ||

            (
              project.get("mode") ===
                "live" &&

              project.get("status") ===
                "test_purchase"
            )
          ) {
            return {
              error:
                "Project environment requires review.",

              status: 409
            };
          }

          const conflict = {
            error:
              "Financial workspace requires review.",

            status: 409
          };

          const version =
            saved.exists

              ? saved.get("version")

              : 0;

          // Validate existing financial
          // configuration ownership.

          if (
            saved.exists &&

            (
              saved.get("by") !== uid ||

              saved.get("mode") !== mode ||

              (
                saved.get("project") !==
                  undefined &&

                saved.get("project") !== id
              ) ||

              !Number.isSafeInteger(
                version
              ) ||

              version < 1
            )
          ) {
            return conflict;
          }

          let current;

          try {
            const raw = saved.exists

              ? saved.get("selected")

              : [];

            current = normalise(raw);

            if (
              JSON.stringify(raw) !==
              JSON.stringify(current)
            ) {
              return conflict;
            }
          } catch {
            return conflict;
          }

          // Return the verified financial
          // configuration to the customer.

          if (body.action === "load") {
            return {
              mode,

              version,

              selected: current
            };
          }

          if (
            body.version !== version ||

            body.mode !== mode
          ) {
            return {
              error:
                "Project changed. Reload before saving.",

              status: 409
            };
          }

          let selected;

          try {
            selected = normalise(
              body.selected
            );
          } catch {
            return {
              error:
                "Invalid financial modules",

              status: 400
            };
          }

          // Avoid creating unnecessary
          // versions for identical changes.

          if (
            saved.exists &&

            JSON.stringify(current) ===
              JSON.stringify(selected)
          ) {
            return {
              mode,

              version,

              selected
            };
          }

          if (
            !Number.isSafeInteger(
              version + 1
            )
          ) {
            return conflict;
          }

          const versions =
            plan.collection(
              "versions"
            );

          const latest = await tx.get(
            versions
              .orderBy(
                "version",

                "desc"
              )
              .limit(1)
          );

          const last =
            latest.docs[0];

          // Confirm that existing historical
          // records agree with the current plan.

          if (
            last &&

            (
              !saved.exists ||

              last.get("version") !==
                version ||

              last.get("by") !== uid ||

              last.get("mode") !== mode ||

              (
                last.get("project") !==
                  undefined &&

                last.get("project") !== id
              ) ||

              JSON.stringify(
                last.get("selected")
              ) !==
                JSON.stringify(current)
            )
          ) {
            return conflict;
          }

          const record = {
            project: id,

            mode,

            selected,

            version: version + 1,

            updated: Date.now(),

            by: uid
          };

          tx.create(
            versions.doc(
              String(record.version)
            ),

            record
          );

          tx.set(
            plan,

            record
          );

          return {
            mode,

            selected,

            version:
              record.version
          };
        }
      );

    return send(
      result,

      result.status ?? 200
    );
  } catch (error) {
    if (error instanceof Blocked) {
      return send(
        {
          error:
            error.message
        },

        error.status
      );
    }

    return send(
      {
        error:
          "Unable to verify project. Reload and retry."
      },

      503
    );
  }
}
