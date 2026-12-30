import {
  identity
} from "@/lib/identity";

import {
  AccessDenied,
  checkAccount
} from "@/lib/productionAccess";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

/* ==========================================
   STOCKAI-PRO
   CUSTOMER WEBSITE BILLING PROFILE
   ========================================== */

function reply(
  data: object,
  status = 200
) {
  return Response.json(data, {
    status,

    headers: {
      "Cache-Control": "private, no-store"
    }
  });
}

/* ==========================================
   VALIDATE PRINTABLE BILLING INFORMATION
   ========================================== */

function clean(
  value: unknown,
  max: number,
  label: string
) {
  const s =
    typeof value === "string"

      ? value
          .trim()
          .replace(/\s+/g, " ")
          .replace(/[–—]/g, "-")
          .replace(/[‘’]/g, "'")
          .replace(/[“”]/g, '"')

      : "";

  if (
    !s ||
    s.length > max ||
    !/^[\x20-\x7e\xa0-\xff]+$/.test(s)
  ) {
    throw new Blocked(
      "Check the " +
        label +
        ". Use up to " +
        max +
        " printable Latin characters.",

      400
    );
  }

  return s;
}

/* ==========================================
   AUTHENTICATED PROFILE MANAGEMENT
   ========================================== */

async function handle(
  req: Request,
  save: boolean
) {
  try {
    const user = await identity(req);

    if (user?.role !== "customer") {
      throw new AccessDenied();
    }

    const {
      db,
      uid
    } = user;

    const body = save
      ? await readJson(req, 4096)
      : null;

    const result = await db.runTransaction(
      async tx => {
        await checkAccount(
          db,
          tx,
          uid
        );

        const ref = db.doc(
          "customers/" + uid
        );

        const row = await tx.get(ref);

        const c = row.data();

        if (!c || !row.updateTime) {
          throw new AccessDenied();
        }

        const version =
          row.updateTime.seconds +
          "-" +
          row.updateTime.nanoseconds;

        /* ==================================
           RETRIEVE EXISTING BILLING PROFILE
           ================================== */

        if (!save) {
          return {
            version,

            billingName:
              c.billingName ||
              c.companyName ||
              c.contactName ||
              "",

            billingAddress:
              c.billingAddress || "",

            vatRegistered:
              c.vatNumber
                ? true
                : c.vatRegistered ?? null,

            vatNumber:
              c.vatNumber || ""
          };
        }

        /* ==================================
           PREVENT ACCIDENTAL OVERWRITES
           ================================== */

        if (
          body?.version !== version
        ) {
          throw new Blocked(
            "Your profile changed. Reload billing details before saving.",

            409
          );
        }

        /* ==================================
           VAT REGISTRATION VALIDATION
           ================================== */

        if (
          typeof body.vatRegistered !==
          "boolean"
        ) {
          throw new Blocked(
            "Select your VAT status.",

            400
          );
        }

        const vatNumber =
          body.vatRegistered &&
          typeof body.vatNumber === "string"

            ? body.vatNumber.trim()

            : "";

        if (
          body.vatRegistered &&
          !/^4\d{9}$/.test(vatNumber)
        ) {
          throw new Blocked(
            "Enter a 10-digit South African VAT number starting with 4.",

            400
          );
        }

        /* ==================================
           UPDATE BILLING FIELDS ONLY
           ================================== */

        tx.update(ref, {
          billingName: clean(
            body.billingName,
            180,
            "invoice name"
          ),

          billingAddress: clean(
            body.billingAddress,
            320,
            "billing address"
          ),

          vatRegistered:
            body.vatRegistered,

          vatNumber
        });

        return {
          saved: true
        };
      }
    );

    return reply(result);
  } catch (error) {
    if (error instanceof AccessDenied) {
      return reply(
        {
          error:
            "Customer access required."
        },

        403
      );
    }

    if (error instanceof Blocked) {
      return reply(
        {
          error: error.message
        },

        error.status
      );
    }

    return reply(
      {
        error:
          "Billing details unavailable. Please try again."
      },

      503
    );
  }
}

/* ==========================================
   READ BILLING PROFILE
   ========================================== */

export function GET(req: Request) {
  return handle(req, false);
}

/* ==========================================
   SAVE BILLING PROFILE
   ========================================== */

export function POST(req: Request) {
  return handle(req, true);
}
