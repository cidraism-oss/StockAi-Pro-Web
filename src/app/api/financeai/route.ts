import {
  identity
} from "@/lib/identity";

import {
  financeAccess,

  Denied
} from "@/lib/financeAccess";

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

const text = (
  value: unknown
) =>
  typeof value === "string"

    ? value.trim()

    : "";

function business(
  data: Record<string, unknown>
) {
  const legalName =
    text(data.legalName);

  const tradingName =
    text(data.tradingName);

  const industry =
    text(data.industry);

  const address =
    text(data.address);

  const {
    start,

    vat
  } = data;

  if (
    !legalName ||

    !industry ||

    legalName.length > 150 ||

    tradingName.length > 150 ||

    industry.length > 100 ||

    address.length > 400 ||

    typeof start !== "number" ||

    !Number.isInteger(start) ||

    start < 1 ||

    start > 12 ||

    typeof vat !== "string" ||

    ![
      "unknown",

      "registered",

      "unregistered"
    ].includes(vat)
  ) {
    return null;
  }

  // Only approved business profile fields
  // may be returned to the customer.

  return {
    legalName,

    tradingName,

    industry,

    address,

    start,

    vat,

    country: "ZA",

    currency: "ZAR"
  };
}

export async function POST(
  req: Request
) {
  try {
    const user =
      await identity(req);

    if (
      user?.role !== "customer"
    ) {
      throw new Denied();
    }

    const {
      uid,

      db
    } = user;

    const data = await readJson(
      req,

      16000
    );

    const {
      mode,

      action
    } = data;

    if (
      ![
        "test",

        "live"
      ].includes(mode) ||

      ![
        "load",

        "save"
      ].includes(action)
    ) {
      return send(
        {
          error:
            "Invalid request"
        },

        400
      );
    }

    const profile =
      business(data);

    if (
      action === "save" &&

      !profile
    ) {
      return send(
        {
          error:
            "Check business details and financial year."
        },

        400
      );
    }

    const result =
      await db.runTransaction(
        async tx => {
          // Confirm the customer's active
          // FinanceAI subscription and workspace.

          const {
            book,

            saved
          } = await financeAccess(
            db,

            tx,

            uid,

            mode
          );

          const version =
            saved.exists

              ? saved.get("version")

              : 0;

          const versions =
            book.collection(
              "profileVersions"
            );

          if (!saved.exists) {
            // Do not recreate a missing
            // workspace over orphaned records.

            const existing =
              await tx.get(
                versions.limit(1)
              );

            if (!existing.empty) {
              throw new Denied();
            }
          } else {
            if (
              !Number.isSafeInteger(
                version
              ) ||

              version < 1
            ) {
              throw new Denied();
            }

            const previous =
              await tx.get(
                versions.doc(
                  String(version)
                )
              );

            const raw =
              saved.get("profile");

            const copy =
              previous.get("profile");

            // Confirm the historical version
            // belongs to this customer,
            // environment and product.

            if (
              !previous.exists ||

              previous.get("owner") !==
                uid ||

              previous.get("mode") !==
                mode ||

              previous.get("product") !==
                "financeai" ||

              previous.get("version") !==
                version ||

              raw?.country !== "ZA" ||

              raw?.currency !== "ZAR" ||

              copy?.country !== "ZA" ||

              copy?.currency !== "ZAR"
            ) {
              throw new Denied();
            }

            const clean =
              business(raw);

            if (
              !clean ||

              JSON.stringify(clean) !==
                JSON.stringify(
                  business(copy)
                )
            ) {
              throw new Denied();
            }

            if (action === "load") {
              return {
                version,

                profile: clean
              };
            }
          }

          // A new customer may not yet
          // have a saved business profile.

          if (action === "load") {
            return {
              version,

              profile: null
            };
          }

          if (
            data.version !== version ||

            !Number.isSafeInteger(
              version + 1
            )
          ) {
            return {
              error:
                "Profile changed. Reload before editing."
            };
          }

          const record = {
            owner: uid,

            mode,

            product: "financeai",

            version: version + 1,

            updated: Date.now(),

            profile
          };

          if (saved.exists) {
            tx.update(
              book,

              record
            );
          } else {
            tx.create(
              book,

              {
                ...record,

                created:
                  record.updated
              }
            );
          }

          // Keep a historical version
          // for financial profile integrity.

          tx.create(
            versions.doc(
              String(record.version)
            ),

            record
          );

          return {
            version:
              record.version,

            profile
          };
        }
      );

    return send(
      result,

      "error" in result
        ? 409
        : 200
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

    if (error instanceof Denied) {
      return send(
        {
          error:
            "FinanceAI access unavailable for this environment."
        },

        403
      );
    }

    return send(
      {
        error:
          "Cannot confirm workspace. Reload before retrying."
      },

      503
    );
  }
}
