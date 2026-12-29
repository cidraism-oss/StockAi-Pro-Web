import { identity } from "@/lib/identity";
import { websiteRevisionAccess } from "@/lib/websiteRevisionAccess.mjs";
import { Blocked, readJson } from "@/lib/uploadShield";
import { checkPreviewWorker } from "@/lib/previewWorkerAccess";
import { AccessDenied } from "@/lib/productionAccess";

function reply(body: object, status = 200) {
  return Response.json(body, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
    },
  });
}

export async function POST(req: Request) {
  try {
    const user = await identity(req);

    if (user?.role !== "customer") {
      return reply({}, 403);
    }

    const { db, uid } = user;

    const {
      job,
      action,
      session,
      notes = "",
      confirm,
      version,
      digest,
      round,
    } = await readJson(req, 16384);

    if (
      typeof job !== "string" ||
      !/^[A-Za-z0-9-]{1,100}$/.test(job) ||
      !["status", "approve", "request_changes"].includes(action) ||
      typeof notes !== "string" ||
      notes.length > 3000 ||
      (action === "request_changes"
        ? !notes.trim()
        : notes !== "") ||
      (action !== "status" &&
        (typeof session !== "string" ||
          !/^[a-f0-9]{40}$/.test(session)))
    ) {
      return reply(
        {
          error: "Invalid review details.",
        },
        400,
      );
    }

    const result = await db.runTransaction(async (tx) => {
      const p = await websiteRevisionAccess(
        db,
        tx,
        job,
        uid,
      );

      if (!p) {
        throw new Blocked(
          "Preview unavailable.",
          404,
        );
      }

      const {
        used,
        limit,
        unpaid,
        reviewId,
      } = p;

      const ref = db.doc(
        "coreWebsiteReviews/" + reviewId,
      );

      const review = await tx.get(ref);

      const summary = {
        unpaid,
        used,
        limit,
        test: p.mode === "test",
      };

      const state =
        action === "approve"
          ? "approved"
          : "changes_requested";

      const message = notes.trim();

      const approving =
        unpaid && action === "approve";

      /*
       * Verify final approval against the
       * customer's current preview permission.
       */

      if (
        approving &&
        (
          confirm !== true ||
          round !== used ||
          !Number.isSafeInteger(version) ||
          version < 1 ||
          typeof digest !== "string" ||
          !/^[a-f0-9]{64}$/.test(digest) ||
          version !== p.account.get("version") ||
          digest !== p.account.get("digest")
        )
      ) {
        throw new Blocked(
          "Refresh your quote and confirm the current preview.",
          409,
        );
      }

      /*
       * Preserve existing review decisions
       * and prevent conflicting submissions.
       */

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
          ) ||
          (
            approving &&
            (
              saved.previewVersion !== version ||
              saved.approvedRound !== used
            )
          )
        ) {
          throw new Blocked(
            "Review mismatch.",
            409,
          );
        }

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
            409,
          );
        }

        return {
          ...summary,
          state: saved.state,
          notes: saved.notes,
        };
      }

      /*
       * Return the current review status.
       */

      if (action === "status") {
        return {
          ...summary,
          state: "pending",
        };
      }

      /*
       * Verify that the customer actually
       * opened the current website preview.
       */

      const opened = (
        await tx.get(
          db.doc(
            "corePreviewSessions/" + session,
          ),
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
          opened.cookieHash,
        )
      ) {
        throw new Blocked(
          "Open the current preview before deciding.",
          409,
        );
      }

      /*
       * Enforce the existing revision limit.
       * Final approval remains available when
       * all included revisions have been used.
       */

      if (
        action === "request_changes" &&
        used >= limit
      ) {
        throw new Blocked(
          "No included revisions remain. Contact support.",
          409,
        );
      }

      /*
       * Revalidate the build, quotation,
       * ownership and current website receipt
       * before accepting final approval.
       */

      if (approving) {
        const build = await tx.get(
          db.doc(
            "coreBuildJobs/" + job,
          ),
        );

        const access = await checkPreviewWorker(
          db,
          tx,
          build,
        );

        const receipt =
          build.get("previewReceipt") ??
          build.get(
            "workflow.receipts.packageDemo",
          );

        if (
          access.owner !== uid ||
          access.project !== p.project ||
          build.get("status") !== "completed" ||
          build.get("previewDigest") !== digest ||
          receipt !== p.receipt ||
          opened.expires <= Date.now()
        ) {
          throw new Blocked(
            "Reopen the latest preview before approving.",
            409,
          );
        }
      }

      /*
       * Save the customer's decision.
       *
       * Revision allowances continue to be
       * deducted only after successful delivery.
       */

      tx.create(ref, {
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

              ...(approving
                ? {
                    approvedRound: used,
                  }
                : {
                    requestedRound: used + 1,
                  }),
            }
          : {}),

        createdAt: Date.now(),
      });

      return {
        ...summary,
        state,
        notes: message,
      };
    });

    return reply(result);
  } catch (error) {
    if (error instanceof Blocked) {
      return reply(
        {
          error: error.message,
        },
        error.status,
      );
    }

    if (error instanceof AccessDenied) {
      return reply(
        {
          error:
            "Refresh your quote and preview before approving.",
        },
        409,
      );
    }

    return reply(
      {
        error: "Review service unavailable.",
      },
      503,
    );
  }
}
