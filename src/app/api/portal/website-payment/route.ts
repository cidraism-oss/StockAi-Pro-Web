import { identity } from "@/lib/identity";

import {
  AccessDenied
} from "@/lib/productionAccess";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  hash
} from "@/lib/previewAccess.mjs";

import {
  startWebsitePayment,
  verifyWebsitePayment
} from "@/lib/websitePayment";

/* ==========================================
   STOCKAI-PRO
   WEBSITE PAYMENT API
   ========================================== */

export const runtime = "nodejs";

/* ==========================================
   PRIVATE PAYMENT RESPONSE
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
   AUTHENTICATED WEBSITE PAYMENT REQUEST
   ========================================== */

export async function POST(req: Request) {
  try {
    const user = await identity(req);

    /* VERIFY CUSTOMER AUTHENTICATION */

    if (
      user?.role !== "customer" ||
      typeof user.email !== "string" ||
      !user.email.trim()
    ) {
      throw new AccessDenied();
    }

    const {
      db,
      uid,
      email
    } = user;

    /* READ LIMITED REQUEST BODY */

    const {
      id,
      action,
      confirm
    } = await readJson(
      req,
      2048
    );

    /* VALIDATE ORIGINAL AGREEMENT ID */

    if (
      typeof id !== "string" ||
      !/^brief-[a-f0-9]{64}$/.test(id)
    ) {
      throw new Blocked(
        "Invalid agreement."
      );
    }

    /* ======================================
       VERIFY EXISTING PAYMENT

       Existing transactions must remain
       verifiable independently of whether
       a new checkout can be initiated.
       ====================================== */

    if (action === "verify") {
      return reply(
        await verifyWebsitePayment(
          db,
          id,
          uid
        )
      );
    }

    /* ======================================
       REQUIRE EXPLICIT PAYMENT CONFIRMATION
       ====================================== */

    if (
      action !== "start" ||
      confirm !== true
    ) {
      throw new Blocked(
        "Confirm the accepted website quote first."
      );
    }

    /* ======================================
       VERIFY LIVE WEBSITE APPROVAL

       Test customers retain their existing
       separate testing workflow.
       ====================================== */

    if (
      process.env.CORE_TEST_CUSTOMER_UID !==
      uid
    ) {
      await db.runTransaction(
        async (tx) => {
          const agreement = (
            await tx.get(
              db.doc(
                "coreAgreements/" + id
              )
            )
          ).data();

          /* VERIFY AGREEMENT OWNERSHIP */

          if (
            !agreement ||
            agreement.owner !== uid
          ) {
            throw new AccessDenied();
          }

          const a = agreement.approval;

          const project =
            "project-" +
            hash(
              JSON.stringify([
                uid,
                id,
                "live"
              ])
            );

          /* ==================================
             VERIFY PERMANENT APPROVAL RECORD
             ================================== */

          if (
            !a ||
            agreement.terms?.engine !==
              "website" ||
            agreement.terms.mode !==
              "live" ||
            agreement.receipt?.project !==
              project ||
            a.digest !== agreement.digest ||
            !Number.isSafeInteger(a.version) ||
            a.version < 1 ||
            a.version !== agreement.terms.version ||
            a.version !==
              agreement.receipt.version ||
            !Number.isSafeInteger(a.round) ||
            a.round < 0 ||
            a.round > 4 ||
            !Number.isSafeInteger(
              a.approvedAt
            ) ||
            a.approvedAt <= 0 ||
            !Number.isSafeInteger(
              agreement.receipt.acceptedAt
            ) ||
            a.approvedAt >
              agreement.receipt.acceptedAt ||
            typeof a.receipt !== "string" ||
            !/^package-v1-[a-f0-9]{64}$/.test(
              a.receipt
            ) ||
            a.reviewId !==
              hash(
                JSON.stringify([
                  "live",
                  uid,
                  project,
                  id,
                  a.receipt
                ])
              )
          ) {
            throw new Blocked(
              "Website approval is missing or outdated. Contact support before paying.",
              409
            );
          }

          /* ==================================
             RETRIEVE ORIGINAL CUSTOMER REVIEW
             ================================== */

          const review = (
            await tx.get(
              db.doc(
                "coreWebsiteReviews/" +
                a.reviewId
              )
            )
          ).data();

          /* ==================================
             VERIFY EXACT APPROVED WEBSITE
             ================================== */

          if (
            !review ||
            review.state !== "approved" ||
            review.owner !== uid ||
            review.mode !== "live" ||
            review.project !== project ||
            review.job !== id ||
            review.receipt !== a.receipt ||
            review.previewDigest !== a.digest ||
            review.previewVersion !==
              a.version ||
            review.approvedRound !== a.round ||
            review.createdAt !== a.approvedAt
          ) {
            throw new Blocked(
              "Website approval could not be confirmed. Contact support.",
              409
            );
          }
        }
      );
    }

    /* ======================================
       INITIALISE WEBSITE BUILD PAYMENT

       Existing payment service independently
       verifies pricing, ownership, operating
       mode and payment availability.
       ====================================== */

    return reply(
      await startWebsitePayment(
        db,
        uid,
        email,
        id
      )
    );
  } catch (e) {
    /* UNAUTHORISED CUSTOMER */

    if (e instanceof AccessDenied) {
      return reply(
        {
          message:
            "Payment unavailable for this account."
        },
        403
      );
    }

    /* CONTROLLED PAYMENT VALIDATION ERROR */

    if (e instanceof Blocked) {
      return reply(
        {
          message: e.message
        },
        e.status
      );
    }

    /* UNEXPECTED PROVIDER OR DATABASE ERROR */

    return reply(
      {
        message:
          "Unable to confirm the result. Check status before paying again."
      },
      503
    );
  }
}
