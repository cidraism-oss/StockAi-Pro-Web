import {
  identity
} from "@/lib/identity";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  digest
} from "@/lib/knowledgePrivacy";

import {
  issueRevisionInvoice
} from "@/lib/issueRevisionInvoice";

/* ==========================================
   STOCKAI-PRO CUSTOMER PORTAL
   WEBSITE REVISION INVOICE DOWNLOADS
   ========================================== */

export async function POST(
  req: Request
) {
  const headers = {
    "Cache-Control":
      "private, no-store"
  };

  try {
    /* ======================================
       VERIFY CUSTOMER AUTHENTICATION
       ====================================== */

    const u =
      await identity(req);

    if (
      u?.role !== "customer" ||

      req.headers.get(
        "sec-fetch-site"
      ) !== "same-origin"
    ) {
      throw new Blocked(
        "Sign in again.",

        403
      );
    }

    /* ======================================
       VALIDATE REVISION IDENTIFIER
       ====================================== */

    const {
      key
    } = await readJson(
      req,

      1024
    );

    if (
      typeof key !== "string" ||

      !/^[a-f0-9]{64}$/.test(key)
    ) {
      throw new Blocked(
        "Invalid request."
      );
    }

    const {
      db,
      uid
    } = u;

    const reference =
      "stockai-revision-" + key;

    /* ======================================
       VERIFY CUSTOMER PAYMENT
       ====================================== */

    const bill = await db.doc(
      "revisionCheckouts/" +
      reference
    ).get();

    if (
      bill.get("owner") !== uid ||

      bill.get("state") !== "paid" ||

      bill.get("reference") !==
        reference
    ) {
      throw new Blocked(
        "Invoice unavailable.",

        404
      );
    }

    /* ======================================
       LOAD CUSTOMER INVOICE
       ====================================== */

    const ref = db.doc(
      "revisionInvoices/" + key
    );

    let row =
      await ref.get();

    /* ======================================
       GENERATE MISSING VERIFIED INVOICE
       ====================================== */

    if (!row.exists) {
      await issueRevisionInvoice(
        db,

        digest([
          uid,

          bill.get("project"),

          bill.get("review")
        ]),

        uid
      );

      row = await ref.get();
    }

    /* ======================================
       VALIDATE STORED PDF
       ====================================== */

    const number =
      row.get("number");

    const pdf =
      row.get("pdf");

    if (
      row.get("owner") !== uid ||

      row.get("reference") !==
        reference ||

      !/^WEB-\d{8,}$/.test(number) ||

      !Buffer.isBuffer(pdf)
    ) {
      throw Error();
    }

    /* ======================================
       RETURN CUSTOMER PDF DOWNLOAD
       ====================================== */

    return new Response(
      new Uint8Array(pdf),

      {
        headers: {
          ...headers,

          "Content-Type":
            "application/pdf",

          "Content-Disposition":
            'attachment; filename="' +
            number +
            '.pdf"',

          "X-Content-Type-Options":
            "nosniff"
        }
      }
    );
  } catch (e) {
    return Response.json(
      {
        message:
          e instanceof Blocked

            ? e.message

            : "Invoice pending review."
      },

      {
        headers,

        status:
          e instanceof Blocked

            ? e.status

            : 503
      }
    );
  }
}
