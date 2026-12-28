import {
  identity
} from "@/lib/identity";

import {
  AccessDenied
} from "@/lib/productionAccess";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  previewSources,
  reservePreview
} from "@/lib/websitePreviewPermit";

import {
  GET as reviewQuote
} from "../accept/route";

/* ==========================================
   STOCKAI-PRO
   PRE-PAYMENT WEBSITE DEVELOPMENT API
   ========================================== */

export const runtime = "nodejs";

/* ==========================================
   PRIVATE CUSTOMER RESPONSE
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
   REQUEST PRIVATE WEBSITE DEVELOPMENT
   ========================================== */

export async function POST(
  req: Request
) {
  try {
    /* VERIFY CUSTOMER AUTHENTICATION */

    const user =
      await identity(req);

    if (
      user?.role !== "customer"
    ) {
      throw new AccessDenied();
    }

    const {
      db,

      uid
    } = user;

    /* ======================================
       READ CUSTOMER PREVIEW REQUEST
       ====================================== */

    const {
      id,

      version,

      digest,

      confirm
    } = await readJson(
      req,
      2048
    );

    /* REQUIRE CUSTOMER CONFIRMATION */

    if (
      confirm !== true ||

      typeof digest !== "string" ||

      !/^[a-f0-9]{64}$/.test(
        digest
      )
    ) {
      throw new Blocked(
        "Confirm the current preview request."
      );
    }

    /* ======================================
       IDENTIFY ORIGINAL SOURCE DOCUMENTS
       ====================================== */

    const refs = previewSources(
      db,

      uid,

      id,

      version
    );

    const before =
      await db.getAll(
        ...refs
      );

    /* VERIFY QUOTATION OWNERSHIP */

    if (
      before[2].get(
        "customer"
      ) !== uid
    ) {
      throw new AccessDenied();
    }

    /* ======================================
       VERIFY APPROVED COMMERCIAL QUOTATION
       ====================================== */

    const url = new URL(
      "/api/portal/accept",

      req.url
    );

    url.searchParams.set(
      "id",

      id
    );

    /*
      Retrieve the verified quotation
      using the existing quotation engine.

      This operation does not accept the
      agreement or initiate payment.
    */

    const response =
      await reviewQuote(
        new Request(
          url,

          {
            method: "GET",

            headers: {
              Authorization:
                req.headers.get(
                  "authorization"
                ) ?? ""
            }
          }
        )
      );

    if (!response.ok) {
      throw new Blocked(
        "Review your quotation before requesting a preview.",

        response.status
      );
    }

    const quote =
      await response.json();

    /* ======================================
       VERIFY QUOTATION AND CUSTOMER SCOPE
       ====================================== */

    if (
      quote.id !== id ||

      quote.version !== version ||

      quote.digest !== digest ||

      quote.mode !== "live" ||

      quote.engine !== "website" ||

      quote.currency !== "ZAR"
    ) {
      throw new Blocked(
        "Complete the declaration and refresh your current quotation.",
        409
      );
    }

    /* ======================================
       CREATE PREVIEW PERMISSION AND JOB
       ====================================== */

    const result =
      await db.runTransaction(
        tx =>
          reservePreview(
            db,

            tx,

            uid,

            id,

            version,

            quote,

            before
          )
      );

    return reply(result);

  } catch (e) {
    /* CONTROLLED VALIDATION ERROR */

    if (e instanceof Blocked) {
      return reply(
        {
          message: e.message
        },

        e.status
      );
    }

    /* UNAUTHORISED CUSTOMER ACCESS */

    if (e instanceof AccessDenied) {
      return reply(
        {
          message:
            "Preview unavailable for this account."
        },

        403
      );
    }

    /* UNEXPECTED PROCESSING ERROR */

    return reply(
      {
        message:
          "Could not confirm the preview request. Retry the same brief."
      },

      503
    );
  }
}
