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
  customerPreviewAccess
} from "@/lib/previewAccess.mjs";

/* ==========================================
   STOCKAI CORE
   CUSTOMER WEBSITE PREVIEW STATUS
   ========================================== */

const reply = (
  state: string,
  progress = 0,
  code = 200
) =>
  Response.json(
    {
      state,
      progress
    },
    {
      status: code,
      headers: {
        "Cache-Control": "private, no-store"
      }
    }
  );

/* ==========================================
   RETRIEVE CURRENT PREVIEW STATUS
   ========================================== */

export async function GET(
  req: Request
) {
  try {
    /* Verify customer identity */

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

    const id = new URL(
      req.url
    ).searchParams.get("id");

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

    /* ======================================
       READ CURRENT WEBSITE BUILD
       ====================================== */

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

        /* Verify customer ownership */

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

        /* Check overall preview entitlement */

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

          /* Generation has completed.
             Hosting registration is pending. */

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

          /* Verify active preview access */

          const p = await customerPreviewAccess(
            db,
            tx,
            id,
            uid
          );

          if (!p) {
            throw new AccessDenied();
          }

          /* Website is available to view */

          if (p.ready) {
            return reply(
              "ready",
              100
            );
          }

          /* Hosting session expired */

          if (p.status === "expired") {
            return reply(
              "expired",
              100
            );
          }

          /* Hosting is being prepared */

          return reply(
            [
              "queued",
              "verifying",
              "verified",
              "starting",
              "hosting"
            ].includes(p.status)
              ? "preparing"
              : "review",
            100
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
