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
   CUSTOMER WEBSITE PREVIEW REQUEST API
   ========================================== */

export const runtime = "nodejs";

/* ==========================================
   PRIVATE CUSTOMER RESPONSE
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
   REQUEST WEBSITE PREVIEW BEFORE PAYMENT
   ========================================== */

export async function POST(
  req: Request
) {
  try {
    /* VERIFY CUSTOMER AUTHENTICATION */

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

    /* READ CUSTOMER REQUEST */

    const {
      id,

      version,

      digest,

      confirm
    } = await readJson(
      req,
      2048
    );

    /* REQUIRE EXPLICIT CUSTOMER CONFIRMATION */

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
       IDENTIFY ORIGINAL BRIEF AND QUOTATION
       ====================================== */

    const refs = previewSources(
      db,

      uid,

      id,

      version
    );

    const before = await db.getAll(
      ...refs
    );

    /* VERIFY QUOTATION OWNERSHIP */

    if (
      before[2].get("customer") !== uid
    ) {
      throw new AccessDenied();
    }

    /* ======================================
       REUSE EXISTING QUOTATION VALIDATION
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
      GET retrieves the validated quote
      without accepting the agreement.
    */

    const response = await reviewQuote(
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
       VERIFY APPROVED WEBSITE QUOTATION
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
       RESERVE PRIVATE WEBSITE PREVIEW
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

            digest,

            before
          )
      );

    return reply(result);

  } catch (e) {
    /* CONTROLLED PREVIEW VALIDATION ERROR */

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
