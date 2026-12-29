import {
  hash
} from "@/lib/previewAccess.mjs";

import {
  identity
} from "@/lib/identity";

import {
  AccessDenied
} from "@/lib/productionAccess";

import {
  checkPreviewWorker
} from "@/lib/previewWorkerAccess";

import {
  websiteRevisionAccess
} from "@/lib/websiteRevisionAccess.mjs";

/* ==========================================
   STOCKAI CORE
   WEBSITE PREVIEW AND REVISION STATUS
   ========================================== */

const reply = (
  state: string,
  progress = 0,
  code = 200,
  extra: object = {}
) =>
  Response.json(
    {
      state,
      progress,
      ...extra
    },
    {
      status: code,

      headers: {
        "Cache-Control": "private, no-store"
      }
    }
  );

/* ==========================================
   RETRIEVE WEBSITE PREVIEW STATUS
   ========================================== */

export async function GET(req: Request) {
  try {
    const user = await identity(req);

    if (user?.role !== "customer") {
      return reply(
        "unavailable",
        0,
        403
      );
    }

    const {
      db,
      uid
    } = user;

    const id = new URL(req.url)
      .searchParams.get("id");

    if (
      !id ||
      !/^brief-[a-f0-9]{64}$/.test(id)
    ) {
      return reply(
        "invalid",
        0,
        400
      );
    }

    return await db.runTransaction(
      async (tx) => {
        const job = await tx.get(
          db.doc(
            "coreBuildJobs/" + id
          )
        );

        if (!job.exists) {
          return reply("new");
        }

        /* ====================================
           VERIFY CUSTOMER OWNERSHIP
           ==================================== */

        if (
          job.get("scope.owner") !== uid ||

          job.get("scope.quoteId") !== id ||

          job.get("engine") !== "website" ||

          job.get("scope.delivery") !== "demo" ||

          job.get("scope.mode") !== "live" ||

          !Number.isSafeInteger(
            job.get("previewExpires")
          )
        ) {
          throw new AccessDenied();
        }

        if (
          job.get("previewExpires") <= Date.now()
        ) {
          return reply("ended");
        }

        const status = job.get("status");

        /* ====================================
           RECOVER RESERVED PREVIEW REQUESTS
           ==================================== */

        if (
          status === "held" &&

          job.get("stage") ===
            "Awaiting preview worker authorisation"
        ) {
          const permit = await tx.get(
            db.doc(
              "coreWebsitePreviewPermits/" + id
            )
          );

          if (
            permit.get("owner") === uid &&

            permit.get("state") === "reserved" &&

            permit.get("digest") ===
              job.get("previewDigest")
          ) {
            return reply("reserved");
          }

          throw new AccessDenied();
        }

        /* ====================================
           COMPLETED WEBSITE GENERATION
           ==================================== */

        if (status === "completed") {
          const receipt =
            job.get("previewReceipt") ??

            job.get(
              "workflow.receipts.packageDemo"
            );

          if (
            typeof receipt !== "string" ||

            !/^package-v1-[a-f0-9]{64}$/.test(
              receipt
            )
          ) {
            throw new AccessDenied();
          }

          const deployment = await tx.get(
            db.doc(
              "coreDemoDeployments/" + receipt
            )
          );

          if (!deployment.exists) {
            await checkPreviewWorker(
              db,
              tx,
              job
            );

            return reply(
              "preparing",
              100
            );
          }

          /* ==================================
             VERIFY ACTIVE PREVIEW PERMISSIONS
             ================================== */

          const p = await websiteRevisionAccess(
            db,
            tx,
            id,
            uid
          );

          if (!p?.unpaid) {
            throw new AccessDenied();
          }

          const review = await tx.get(
            db.doc(
              "coreWebsiteReviews/" + p.reviewId
            )
          );

          let stage = "pending";

          /* ==================================
             RETRIEVE CUSTOMER REVIEW STATUS
             ================================== */

          if (review.exists) {
            if (
              review.get("job") !== id ||

              review.get("owner") !== uid ||

              review.get("project") !==
                p.project ||

              review.get("mode") !== p.mode ||

              review.get("receipt") !== receipt ||

              review.get("previewDigest") !==
                p.account.get("digest") ||

              review.get("previewVersion") !==
                p.account.get("version")
            ) {
              throw new AccessDenied();
            }

            if (
              review.get("state") ===
                "changes_requested"
            ) {
              if (
                review.get("requestedRound") !==
                  p.used + 1
              ) {
                throw new AccessDenied();
              }

              /* ==============================
                 RETRIEVE REVISION WORKER STATE
                 ============================== */

              const work = await tx.get(
                db.doc(
                  "coreWebsiteRevisions/" +
                    p.reviewId
                )
              );

              if (
                work.exists &&
                (
                  work.get("reviewId") !==
                    p.reviewId ||

                  work.get("job") !== id ||

                  work.get("owner") !== uid ||

                  work.get("mode") !== p.mode ||

                  work.get("project") !==
                    p.project ||

                  work.get("sourceReceipt") !==
                    receipt ||

                  work.get("round") !==
                    p.used + 1
                )
              ) {
                throw new AccessDenied();
              }

              const status = work.get("status");

              stage = !work.exists
                ? "submitted"

                : [
                    "queued",
                    "verifying",
                    "verified",
                    "planning",
                    "planned",
                    "generating",
                    "generated",
                    "assembled",
                    "checking",
                    "quality_passed",
                    "blocked",
                    "limit_reached"
                  ].includes(status)

                  ? status

                  : "held";

              /* Identify automatic repair */

              if (
                stage === "checking" &&
                work.get("repairPending")
              ) {
                stage = "repairing";
              }

              /* ==============================
                 VERIFY REVISED WEBSITE HOSTING
                 ============================== */

              if (stage === "quality_passed") {
                const candidate = work.get(
                  "candidateId"
                );

                const digest = work.get(
                  "checkedDigest"
                );

                if (
                  !candidate ||

                  !digest ||

                  digest !== work.get(
                    "candidateDigest"
                  )
                ) {
                  throw new AccessDenied();
                }

                const key = hash(
                  JSON.stringify([
                    "revision-v1",
                    p.reviewId,
                    candidate,
                    digest
                  ])
                );

                const slot = await tx.get(
                  db.doc(
                    "coreDemoDeployments/package-v1-" +
                      key
                  )
                );

                if (
                  slot.get("status") ===
                    "hosting_failed"
                ) {
                  stage = "held";
                }
              }
            } else {
              stage =
                review.get("state") === "approved"
                  ? "approved"
                  : "held";
            }
          }

          /* ==================================
             RETURN CURRENT CUSTOMER STATUS
             ================================== */

          const state = p.ready
            ? "ready"

            : p.status === "expired"
              ? "expired"

              : [
                  "queued",
                  "verifying",
                  "verified",
                  "starting",
                  "hosting"
                ].includes(p.status)

                ? "preparing"

                : "review";

          return reply(
            state,

            100,

            200,

            {
              stage,

              used: p.used,

              limit: p.limit,

              expires: p.ready
                ? p.expires
                : null
            }
          );
        }

        /* ====================================
           ACTIVE WEBSITE GENERATION
           ==================================== */

        await checkPreviewWorker(
          db,
          tx,
          job
        );

        const n = job.get("progress");

        const progress =
          Number.isInteger(n) &&
          n >= 0 &&
          n <= 100
            ? n
            : 0;

        if (
          status === "queued" ||
          status === "running"
        ) {
          return reply(
            status,
            progress
          );
        }

        /* ====================================
           RECOVERY AND MANUAL REVIEW
           ==================================== */

        return reply(
          status === "failed" &&

          Number.isSafeInteger(
            job.get("retryAt")
          )

            ? "retrying"

            : "review",

          progress
        );
      }
    );
  } catch (e) {
    return e instanceof AccessDenied
      ? reply(
          "unavailable",
          0,
          403
        )
      : reply(
          "error",
          0,
          503
        );
  }
}
