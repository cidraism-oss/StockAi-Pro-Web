import {
  FieldPath
} from "firebase-admin/firestore";

import {
  identity
} from "@/lib/identity";

import {
  Blocked,
  readJson
} from "@/lib/uploadShield";

import {
  retryRelease
} from "@/lib/revisionRecovery.mjs";

/* ==========================================
   STOCKAI CORE
   SUPER ADMIN WEBSITE REVISION RECOVERY
   ========================================== */

export const dynamic =
  "force-dynamic";

export const runtime =
  "nodejs";

/* ==========================================
   STANDARD ADMIN RESPONSE
   ========================================== */

const reply = (
  body: unknown,
  status = 200
) =>
  Response.json(
    body,
    {
      status,

      headers: {
        "Cache-Control":
          "private, no-store"
      }
    }
  );

/* ==========================================
   VERIFY SUPER ADMIN AUTHORITY
   ========================================== */

async function administrator(
  req: Request
) {
  const user =
    await identity(req);

  if (
    !user ||

    user.role !== "admin" ||

    !process.env.STOCKAI_OWNER_UID ||

    user.uid !==
      process.env.STOCKAI_OWNER_UID
  ) {
    return null;
  }

  return user;
}

/* ==========================================
   RETRIEVE RECOVERY QUEUE
   ========================================== */

export async function GET(
  req: Request
) {
  try {
    const user =
      await administrator(req);

    if (!user) {
      return reply({}, 403);
    }

    const {
      db
    } = user;

    const params =
      new URL(req.url).searchParams;

    const mode =
      params.get("mode") ?? "live";

    const category =
      params.get("category") ?? "hosting";

    const after =
      params.get("after");

    /* VALIDATE OPERATING MODE */

    if (
      ![
        "test",
        "live"
      ].includes(mode)
    ) {
      return reply(
        {
          error: "Invalid mode"
        },
        400
      );
    }

    /* VALIDATE RECOVERY CATEGORY */

    if (
      ![
        "hosting",
        "held"
      ].includes(category)
    ) {
      return reply(
        {
          error: "Invalid category"
        },
        400
      );
    }

    /* ======================================
       RETRIEVE FAILED HOSTING DEPLOYMENTS
       ====================================== */

    if (category === "hosting") {
      if (
        after &&

        !/^package-v1-[a-f0-9]{64}$/.test(
          after
        )
      ) {
        return reply({}, 400);
      }

      const query = db
        .collection("coreDemoDeployments")

        .where(
          "mode",
          "==",
          mode
        )

        .where(
          "status",
          "==",
          "hosting_failed"
        )

        .orderBy(
          FieldPath.documentId()
        );

      const page = await (
        after
          ? query.startAfter(after)
          : query
      )
        .limit(26)
        .get();

      /* IDENTIFY REVISION DEPLOYMENTS */

      const candidates = page.docs
        .slice(0, 25)

        .filter(
          doc =>
            typeof doc.get(
              "revisionId"
            ) === "string" &&

            /^[a-f0-9]{64}$/.test(
              doc.get("revisionId")
            )
        );

      /* RETRIEVE PREVIOUS ADMIN DECISIONS */

      const decisions =
        candidates.length
          ? await db.getAll(
              ...candidates.map(
                doc =>
                  doc.ref
                    .collection(
                      "recoveryDecisions"
                    )
                    .doc(
                      "extra-host-attempt"
                    )
              )
            )
          : [];

      const rows = candidates.map(
        (doc, index) => {
          const data = doc.data();

          const previouslyRecovered =
            decisions[index]?.exists === true;

          const eligible =
            !previouslyRecovered &&

            data.hostAttempts === 3 &&

            data.lease == null &&

            data.leaseUntil == null &&

            [
              "Preview launch or health check failed",

              "Invalid deployment or hosting retry limit"
            ].includes(data.reason);

          return {
            receipt: doc.id,

            revisionId:
              data.revisionId,

            owner:
              data.owner,

            project:
              data.project,

            job:
              data.job,

            mode:
              data.mode,

            status:
              data.status,

            attempts:
              data.hostAttempts ?? 0,

            reason:
              typeof data.reason === "string"
                ? data.reason.slice(0, 500)
                : "Hosting unsuccessful",

            updated:
              data.updated ?? null,

            previouslyRecovered,

            canRequestRetry: eligible,

            requiresInvestigation:
              !eligible
          };
        }
      );

      return reply({
        category,

        mode,

        count: rows.length,

        rows,

        next:
          page.size > 25
            ? page.docs[24].id
            : null
      });
    }

    /* ======================================
       RETRIEVE HELD AI REVISION REQUESTS
       ====================================== */

    if (
      after &&

      !/^[a-f0-9]{64}$/.test(after)
    ) {
      return reply({}, 400);
    }

    const query = db
      .collection("coreWebsiteRevisions")

      .where(
        "mode",
        "==",
        mode
      )

      .where(
        "status",
        "==",
        "held"
      )

      .orderBy(
        FieldPath.documentId()
      );

    const page = await (
      after
        ? query.startAfter(after)
        : query
    )
      .limit(26)
      .get();

    const rows = page.docs
      .slice(0, 25)

      .map(doc => {
        const data = doc.data();

        const reason =
          typeof data.reason === "string"
            ? data.reason.slice(0, 500)
            : "Manual review required";

        /* FLAG POSSIBLE UNCONFIRMED AI COST */

        const uncertainCost =
          Boolean(data.repairPending) ||

          [
            "planning_outcome_unknown",

            "generation_outcome_unknown",

            "repair_outcome_unknown"
          ].includes(reason);

        return {
          revisionId:
            doc.id,

          owner:
            data.owner,

          project:
            data.project,

          job:
            data.job,

          mode:
            data.mode,

          status:
            data.status,

          round:
            data.round ?? null,

          reason,

          repairAttempts:
            data.repairAttempts ?? 0,

          checkAttempts:
            data.checkAttempts ?? 0,

          updated:
            data.updated ?? null,

          uncertainCost,

          automaticRetryAllowed:
            false,

          requiresInvestigation:
            true
        };
      });

    return reply({
      category,

      mode,

      count: rows.length,

      rows,

      next:
        page.size > 25
          ? page.docs[24].id
          : null
    });

  } catch {
    return reply(
      {
        error:
          "Revision recovery information unavailable"
      },
      503
    );
  }
}

/* ==========================================
   AUTHORISE WEBSITE HOSTING RECOVERY
   ========================================== */

export async function POST(
  req: Request
) {
  try {
    const user =
      await administrator(req);

    if (!user) {
      return reply({}, 403);
    }

    const body =
      await readJson(
        req,
        4096
      );

    if (
      !body ||

      typeof body !== "object" ||

      Array.isArray(body) ||

      body.action !== "retry_hosting"
    ) {
      return reply(
        {
          error:
            "Invalid recovery action"
        },
        400
      );
    }

    const {
      mode,
      receipt,
      updated,
      reason
    } = body;

    /* ======================================
       VALIDATE ADMIN RECOVERY INSTRUCTION
       ====================================== */

    if (
      ![
        "test",
        "live"
      ].includes(mode) ||

      typeof receipt !== "string" ||

      !/^package-v1-[a-f0-9]{64}$/.test(
        receipt
      ) ||

      !Number.isSafeInteger(updated) ||

      typeof reason !== "string" ||

      !reason.trim() ||

      reason.length > 500
    ) {
      return reply(
        {
          error:
            "A valid release and recovery reason are required"
        },
        400
      );
    }

    /* ======================================
       EXECUTE AUTHORISED RECOVERY
       ====================================== */

    const state =
      await retryRelease(
        user.db,

        {
          mode,

          receipt,

          updated,

          reason: reason.trim()
        },

        user.uid
      );

    /* SUCCESSFUL RECOVERY REGISTRATION */

    if (state === "queued") {
      return reply({
        success: true,

        state,

        message:
          "Website hosting recovery authorised.",

        additionalHostingAttempts: 1,

        aiGenerationRequested: false
      });
    }

    /* INVALID REQUEST */

    if (state === "invalid") {
      return reply(
        {
          success: false,

          state,

          message:
            "Invalid recovery request."
        },
        400
      );
    }

    /* RECOVERY ALLOWANCE EXHAUSTED */

    if (state === "already_used") {
      return reply(
        {
          success: false,

          state,

          message:
            "The additional hosting attempt has already been authorised."
        },
        409
      );
    }

    /* CUSTOMER OR PLATFORM RESTRICTION */

    if (state === "blocked") {
      return reply(
        {
          success: false,

          state,

          message:
            "Current customer or platform restrictions prevent recovery."
        },
        409
      );
    }

    /* CHANGED WEBSITE VERSION */

    if (
      [
        "stale",

        "revision_changed",

        "quality_changed",

        "invalid_release"
      ].includes(state)
    ) {
      return reply(
        {
          success: false,

          state,

          message:
            "The website revision or quality approval requires investigation."
        },
        409
      );
    }

    return reply(
      {
        success: false,

        state,

        message:
          "This website deployment is no longer eligible for recovery."
      },
      409
    );

  } catch (error) {
    return reply(
      {
        error:
          "Unable to complete revision recovery."
      },

      error instanceof Blocked
        ? error.status
        : 503
    );
  }
}
