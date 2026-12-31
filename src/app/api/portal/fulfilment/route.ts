import {
  randomUUID
} from "node:crypto";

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
  productionAccess,
  AccessDenied
} from "@/lib/productionAccess";

import {
  readJson,
  Blocked
} from "@/lib/uploadShield";

import {
  empty,
  validate
} from "@/lib/fulfilment";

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

export async function POST(
  req: Request
) {
  try {
    const user = await identity(req);

    if (user?.role !== "customer") {
      throw new AccessDenied();
    }

    const {
      uid,
      db
    } = user;

    const {
      project,
      action,
      version,
      settings
    } = await readJson(
      req,
      65536
    );

    if (
      !safeId(project) ||

      ![
        "read",
        "save"
      ].includes(action)
    ) {
      throw new Blocked(
        "Invalid website."
      );
    }

    const result = await db.runTransaction(
      async (tx) => {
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

          "shop"
        );

        if (!approved.includes("shop")) {
          throw new AccessDenied();
        }

        const ref = root
          .collection("_system")
          .doc("fulfilment-v1");

        const row =
          await tx.get(ref);

        const current =
          row.get("version") ?? "";

        if (action === "read") {
          return {
            version:
              current,

            settings:
              row.get("settings") ?? empty
          };
        }

        if (version !== current) {
          throw new Blocked(
            "Reload settings before saving.",
            409
          );
        }

        let value;

        try {
          value = validate(settings);
        } catch {
          throw new Blocked(
            "Check addresses, unique rates and SKU parcel measurements."
          );
        }

        const next = randomUUID();

        tx.set(
          ref,

          {
            settings:
              value,

            version:
              next,

            updatedAt:
              FieldValue.serverTimestamp()
          }
        );

        return {
          version:
            next,

          settings:
            value
        };
      }
    );

    return reply(result);
  } catch (e) {
    return reply(
      {
        message:
          e instanceof Blocked
            ? e.message
            : "Select a shop you own."
      },

      e instanceof Blocked
        ? 400
        : 403
    );
  }
}
