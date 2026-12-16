import {
  identity
} from "../../../../lib/identity";

import {
  environment,
  normalise,
  safeId
} from "../../../../lib/projectFinance";

export const runtime = "nodejs";

const send = (
  data: unknown,
  status = 200
) =>
  Response.json(data, {
    status,

    headers: {
      "Cache-Control": "private, no-store"
    }
  });

export async function POST(
  req: Request
) {
  try {
    const u = await identity(req);

    if (
      u?.role !== "customer" ||
      !safeId(u.uid)
    ) {
      return send(
        {
          error: "Customer only"
        },
        403
      );
    }

    const body = await req
      .json()
      .catch(() => null);

    const id = body?.project;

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
    } = u;

    const customer = db
      .collection("customers")
      .doc(uid);

    const purchase = db
      .collection("appBuilderPurchases")
      .doc(id);

    const plan = customer
      .collection("financePlans")
      .doc(id);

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

            db
              .collection("users")
              .doc(uid),

            purchase,

            plan
          );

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

          const version =
            saved.get("version") ?? 0;

          if (body.action === "load") {
            return {
              mode,

              version,

              selected: normalise(
                saved.get("selected") ?? []
              )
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

          if (
            saved.exists &&
            saved.get("mode") === mode &&
            JSON.stringify(
              saved.get("selected")
            ) === JSON.stringify(selected)
          ) {
            return {
              mode,

              version,

              selected
            };
          }

          const record = {
            mode,

            selected,

            version: version + 1,

            updated: Date.now(),

            by: uid
          };

          tx.create(
            plan
              .collection("versions")
              .doc(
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

            version: record.version
          };
        }
      );

    return send(
      result,

      result.status ?? 200
    );
  } catch {
    return send(
      {
        error:
          "Unable to verify project. Reload and retry."
      },
      503
    );
  }
}
