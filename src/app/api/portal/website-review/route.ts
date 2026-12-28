import {
  identity
} from "@/lib/identity";

import {
  websiteRevisionAccess
} from "@/lib/websiteRevisionAccess.mjs";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

/* ==========================================
   STOCKAI CORE
   CUSTOMER WEBSITE REVIEW MANAGEMENT
   ========================================== */

function reply(
  body: object,
  status = 200
) {
  return Response.json(
    body,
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
   CUSTOMER WEBSITE REVIEW REQUEST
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
      return reply({}, 403);
    }

    const {
      db,
      uid
    } = user;

    const {
      job,
      action,
      session,
      notes = ""
    } = await readJson(
      req,
      16384
    );

    /* ======================================
       VALIDATE REVIEW INFORMATION
       ====================================== */

    if (
      typeof job !== "string" ||

      !/^[A-Za-z0-9-]{1,100}$/.test(job) ||

      ![
        "status",
        "approve",
        "request_changes"
      ].includes(action) ||

      typeof notes !== "string" ||

      notes.length > 3000 ||

      (
        action === "request_changes"
          ? !notes.trim()
          : notes !== ""
      ) ||

      (
        action !== "status" &&
        (
          typeof session !== "string" ||

          !/^[a-f0-9]{40}$/.test(session)
        )
      )
    ) {
      return reply(
        {
          error: "Invalid review details."
        },
        400
      );
    }

    /* ======================================
       PROCESS CUSTOMER REVIEW
       ====================================== */

    const result = await db.runTransaction(
      async (tx) => {
        const p = await websiteRevisionAccess(
          db,
          tx,
          job,
          uid
        );

        if (!p) {
          throw new Blocked(
            "Preview unavailable.",
            404
          );
        }

        const {
          used,
          limit,
          unpaid,
          reviewId
        } = p;

        const ref = db.doc(
          "coreWebsiteReviews/" + reviewId
        );

        const review = await tx.get(ref);

        /* ====================================
           CUSTOMER REVISION SUMMARY
           ==================================== */

        const summary = {
          unpaid,

          used,

          limit,

          test: p.mode === "test"
        };

        const state =
          action === "approve"
            ? "approved"
            : "changes_requested";

        const message = notes.trim();

        /* ====================================
           PREVENT DUPLICATE REVIEW DECISIONS
           ==================================== */

        if (review.exists) {
          const saved = review.data()!;

          if (
            saved.owner !== uid ||

            saved.project !== p.project ||

            saved.job !== job ||

            saved.receipt !== p.receipt ||

            saved.mode !== p.mode ||

            (
              unpaid &&
              saved.previewDigest !==
                p.account.get("digest")
            )
          ) {
            throw new Blocked(
              "Review mismatch.",
              409
            );
          }

          /* Repeated submission of the same
             request returns the existing result. */

          if (
            action !== "status" &&
            (
              saved.state !== state ||

              saved.notes !== message ||

              saved.session !== session
            )
          ) {
            throw new Blocked(
              "A decision already exists. Refresh the review.",
              409
            );
          }

          return {
            ...summary,

            state: saved.state,

            notes: saved.notes
          };
        }

        /* ====================================
           RETURN CURRENT REVIEW STATUS
           ==================================== */

        if (action === "status") {
          return {
            ...summary,

            state: "pending"
          };
        }

        /* ====================================
           PROTECT PRE-PAYMENT APPROVAL

           Final approval will be connected
           to the verified payment handover.
           ==================================== */

        if (
          unpaid &&
          action === "approve"
        ) {
          throw new Blocked(
            "Final preview approval is not available yet.",
            409
          );
        }

        /* ====================================
           VERIFY CUSTOMER OPENED THE WEBSITE
           ==================================== */

        const opened = (
          await tx.get(
            db.doc(
              "corePreviewSessions/" + session
            )
          )
        ).data();

        if (
          !p.ready ||

          !opened ||

          opened.owner !== uid ||

          opened.job !== job ||

          opened.mode !== p.mode ||

          opened.receipt !== p.receipt ||

          opened.lease !== p.lease ||

          opened.expires !== p.expires ||

          opened.expires <= Date.now() ||

          opened.ticketHash !== null ||

          typeof opened.cookieHash !== "string" ||

          !/^[a-f0-9]{64}$/.test(
            opened.cookieHash
          )
        ) {
          throw new Blocked(
            "Open the current preview before deciding.",
            409
          );
        }

        /* ====================================
           ENFORCE INCLUDED REVISION LIMIT
           ==================================== */

        if (
          action === "request_changes" &&
          used >= limit
        ) {
          throw new Blocked(
            "No included revisions remain. Contact support.",
            409
          );
        }

        /* ====================================
           RECORD CUSTOMER REVIEW DECISION
           ==================================== */

        tx.create(
          ref,
          {
            owner: uid,

            job,

            project: p.project,

            mode: p.mode,

            receipt: p.receipt,

            session,

            state,

            notes: message,

            ...(unpaid
              ? {
                  previewDigest:
                    p.account.get("digest"),

                  previewVersion:
                    p.account.get("version"),

                  requestedRound:
                    used + 1
                }
              : {}),

            createdAt: Date.now()
          }
        );

        /* The revision allowance will be
           deducted after successful delivery
           of the updated website. */

        return {
          ...summary,

          state,

          notes: message
        };
      }
    );

    return reply(result);
  } catch (error) {
    /* ======================================
       CUSTOMER VALIDATION ERRORS
       ====================================== */

    if (error instanceof Blocked) {
      return reply(
        {
          error: error.message
        },
        error.status
      );
    }

    /* ======================================
       TEMPORARY SERVICE FAILURE
       ====================================== */

    return reply(
      {
        error: "Review service unavailable."
      },
      503
    );
  }
}
