import {
  identity
} from "../../../lib/identity";

import {
  financeAccess,
  Denied
} from "../../../lib/financeAccess";

export const runtime = "nodejs";

const send = (
  data: unknown,
  status = 200
) =>
  Response.json(data, {
    status,

    headers: {
      "Cache-Control":
        "private, no-store"
    }
  });

const text = (v: unknown) =>
  typeof v === "string"
    ? v.trim()
    : "";

export async function POST(
  req: Request
) {
  try {
    const user = await identity(req);

    if (user?.role !== "customer") {
      throw new Denied();
    }

    const {
      uid,
      db
    } = user;

    const data = await req
      .json()
      .catch(() => null);

    if (
      !data ||
      ![
        "test",
        "live"
      ].includes(data.mode) ||
      ![
        "load",
        "save"
      ].includes(data.action)
    ) {
      return send(
        {
          error: "Invalid request"
        },
        400
      );
    }

    const {
      mode,
      action
    } = data;

    const profile = {
      legalName:
        text(data.legalName),

      tradingName:
        text(data.tradingName),

      industry:
        text(data.industry),

      address:
        text(data.address),

      start: data.start,

      vat: data.vat,

      country: "ZA",

      currency: "ZAR"
    };

    if (
      action === "save" &&
      (
        !profile.legalName ||
        !profile.industry ||
        profile.legalName.length > 150 ||
        profile.tradingName.length > 150 ||
        profile.industry.length > 100 ||
        profile.address.length > 400 ||
        !Number.isInteger(profile.start) ||
        profile.start < 1 ||
        profile.start > 12 ||
        ![
          "unknown",
          "registered",
          "unregistered"
        ].includes(profile.vat)
      )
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
            saved.get("version") ?? 0;

          if (action === "load") {
            return {
              version,

              profile:
                saved.get("profile") ?? null
            };
          }

          if (data.version !== version) {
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

                created: record.updated
              }
            );
          }

          tx.create(
            book
              .collection("profileVersions")
              .doc(
                String(record.version)
              ),

            record
          );

          return {
            version: record.version,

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
  } catch (e) {
    return e instanceof Denied
      ? send(
          {
            error:
              "FinanceAI access unavailable for this environment."
          },
          403
        )
      : send(
          {
            error:
              "Cannot confirm workspace. Reload before retrying."
          },
          503
        );
  }
}
