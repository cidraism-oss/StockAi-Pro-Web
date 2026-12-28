import {
  activatePreview
} from "@/lib/previewWorkerAccess";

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
   STOCKAI CORE
   AUTOMATIC WEBSITE PREVIEW REQUEST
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
        "Cache-Control": "private, no-store"
      }
    }
  );
}

/* ==========================================
   CUSTOMER WEBSITE PREVIEW REQUEST
   ========================================== */

export async function POST(
  req: Request
) {
  try {
    /* ======================================
       VERIFY CUSTOMER IDENTITY
       ====================================== */

    const user = await identity(req);

    if (user?.role !== "customer") {
      throw new AccessDenied();
    }

    const {
      db,
      uid
    } = user;

    /* ======================================
       VALIDATE REQUEST INFORMATION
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

    if (
      confirm !== true ||

      typeof digest !== "string" ||

      !/^[a-f0-9]{64}$/.test(digest)
    ) {
      throw new Blocked(
        "Confirm the current preview request."
      );
    }

    /* ======================================
       RETRIEVE CURRENT BRIEF AND QUOTATION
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

    if (
      before[2].get("customer") !== uid
    ) {
      throw new AccessDenied();
    }

    /* ======================================
       REVALIDATE CURRENT QUOTATION
       ====================================== */

    const url = new URL(
      "/api/portal/accept",
      req.url
    );

    url.searchParams.set(
      "id",
      id
    );

    const response = await reviewQuote(
      new Request(
        url,
        {
          method: "GET",

          headers: {
            Authorization:
              req.headers.get("authorization") ??
              ""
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

    const quote = await response.json();

    /* ======================================
       CONFIRM WEBSITE QUOTATION IDENTITY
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
       PREVENT UNSUPPORTED FINANCIAL MODULES
       FROM ENTERING UNPAID PREVIEWS
       ====================================== */

    if (
      !Array.isArray(quote.finance) ||
      quote.finance.length
    ) {
      throw new Blocked(
        "Finance modules are unavailable in unpaid previews.",
        409
      );
    }

    /* ======================================
       RESERVE CUSTOMER PREVIEW
       ====================================== */

    await db.runTransaction(
      (tx) =>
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

    /* ======================================
       AUTOMATICALLY ACTIVATE BUILD QUEUE
       ====================================== */

    return reply(
      await activatePreview(
        db,
        uid,
        id,
        version,
        digest
      )
    );
  } catch (e) {
    /* ======================================
       HANDLE REQUEST VALIDATION ERRORS
       ====================================== */

    if (e instanceof Blocked) {
      return reply(
        {
          message: e.message
        },
        e.status
      );
    }

    /* ======================================
       HANDLE UNAUTHORISED ACCESS
       ====================================== */

    if (e instanceof AccessDenied) {
      return reply(
        {
          message:
            "Preview unavailable for this account."
        },
        403
      );
    }

    /* ======================================
       HANDLE TEMPORARY SERVICE FAILURE
       ====================================== */

    return reply(
      {
        message:
          "Could not confirm the preview request. Retry the same brief."
      },
      503
    );
  }
}
