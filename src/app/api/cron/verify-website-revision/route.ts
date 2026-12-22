import {
  randomUUID
} from "node:crypto";

import {
  database
} from "@/lib/store";

import {
  inspect
} from "@/lib/buildGuard";

import {
  validId
} from "@/lib/engineQueue";

import {
  safeId
} from "@/lib/projectFinance";

import {
  access,
  hash
} from "@/lib/previewAccess.mjs";

import {
  readDemoPackage
} from "@/lib/packageWorker";

export const dynamic = "force-dynamic";

export const runtime = "nodejs";

function reply(
  state: string,
  status = 200
) {
  return Response.json(
    {
      state
    },
    {
      status,

      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}

/* ==========================================
   WEBSITE REVISION VERIFICATION WORKER
   ========================================== */

export async function GET(
  req: Request
) {
  const secret =
    process.env.CRON_SECRET;

  if (
    !secret ||

    req.headers.get("authorization") !==
      "Bearer " + secret
  ) {
    return reply(
      "unauthorized",
      401
    );
  }

  /* VERIFY OPERATING ENVIRONMENT */

  const mode = new URL(
    req.url
  ).searchParams.get(
    "mode"
  );

  if (
    mode !== "test" &&
    mode !== "live"
  ) {
    return reply(
      "invalid_mode",
      400
    );
  }

  try {
    const db = database();

    const queue = db
      .collection(
        "coreWebsiteRevisions"
      )
      .where(
        "mode",
        "==",
        mode
      );

    const token = randomUUID();

    /* ========================================
       TRANSACTIONAL WORKER CONTROL
       ======================================== */

    async function step(
      id?: string,
      count?: number
    ) {
      return db.runTransaction(
        async tx => {
          const [
            flags,
            platform,
            guard
          ] = await tx.getAll(
            db.doc(
              "settings/coreEngines"
            ),

            db.doc(
              "settings/platform"
            ),

            db.doc(
              "settings/buildGuard"
            )
          );

          /* PLATFORM OPERATIONAL CONTROLS */

          if (
            flags.get("core") !== true ||

            flags.get("website") !== true ||

            platform.get("maintenance") === true ||

            platform.get("demosPaused") === true
          ) {
            return {
              state: "paused"
            };
          }

          /* ==================================
             RECOVER EXPIRED WORKER CLAIMS
             OR SELECT A NEW REQUEST
             ================================== */

          const row = id

            ? await tx.get(
                db.doc(
                  "coreWebsiteRevisions/" +
                  id
                )
              )

            : (
                await tx.get(
                  queue
                    .where(
                      "status",
                      "==",
                      "verifying"
                    )
                    .where(
                      "leaseUntil",
                      "<=",
                      Date.now()
                    )
                    .orderBy(
                      "leaseUntil"
                    )
                    .limit(1)
                )
              ).docs[0]

              ?? (
                await tx.get(
                  queue
                    .where(
                      "status",
                      "==",
                      "queued"
                    )
                    .orderBy(
                      "updated"
                    )
                    .limit(1)
                )
              ).docs[0];

          const data = row?.data();

          if (!data) {
            return {
              state: id
                ? "lost"
                : "idle"
            };
          }

          const {
            job,
            owner,
            project,
            sourceReceipt,
            attempts,
            round,
            notesHash
          } = data;

          /* ==================================
             VERIFY WORKER OWNERSHIP
             ================================== */

          if (
            id && (
              data.status !== "verifying" ||

              data.token !== token ||

              !Number.isSafeInteger(
                data.leaseUntil
              ) ||

              data.leaseUntil <= Date.now()
            )
          ) {
            return {
              state: "lost"
            };
          }

          /* ==================================
             SAFE WORKER COMPLETION
             ================================== */

          function finish(
            state: string,
            reason: string
          ) {
            tx.update(
              row.ref,
              {
                status: state,

                reason,

                token: null,

                leaseUntil: null,

                updated: Date.now()
              }
            );

            return {
              state
            };
          }

          /* ==================================
             VALIDATE REVISION RECORD
             ================================== */

          if (
            !validId(job) ||

            !safeId(owner) ||

            !safeId(project) ||

            data.mode !== mode ||

            data.reviewId !== row.id ||

            typeof sourceReceipt !== "string" ||

            !/^package-v1-[a-f0-9]{64}$/.test(
              sourceReceipt
            ) ||

            row.id !== hash(
              JSON.stringify([
                mode,
                owner,
                project,
                job,
                sourceReceipt
              ])
            ) ||

            !Number.isSafeInteger(attempts) ||

            attempts < 0 ||

            (
              !id &&
              attempts >= 3
            )
          ) {
            return finish(
              "held",
              "invalid_record_or_retry_limit"
            );
          }

          /* ==================================
             RETRIEVE ORIGINAL CUSTOMER REVIEW
             ================================== */

          const [
            review,
            purchase
          ] = await tx.getAll(
            db.doc(
              "coreWebsiteReviews/" +
              row.id
            ),

            db.doc(
              "appBuilderPurchases/" +
              project
            )
          );

          const notes =
            review.get("notes");

          /* VERIFY ORIGINAL INSTRUCTIONS */

          if (
            review.get("state") !==
              "changes_requested" ||

            review.get("job") !== job ||

            review.get("owner") !== owner ||

            review.get("project") !== project ||

            review.get("mode") !== mode ||

            review.get("receipt") !==
              sourceReceipt ||

            typeof notes !== "string" ||

            !notes.trim() ||

            notes.length > 3000 ||

            hash(notes) !== notesHash
          ) {
            return finish(
              "held",
              "review_changed"
            );
          }

          /* ==================================
             VERIFY SOURCE WEBSITE ACCESS
             ================================== */

          const preview = await access(
            db,
            tx,
            job,
            owner
          );

          if (
            !preview ||

            preview.project !== project ||

            preview.mode !== mode ||

            preview.receipt !== sourceReceipt
          ) {
            return finish(
              "held",
              "source_unavailable"
            );
          }

          /* ==================================
             VERIFY REVISION ENTITLEMENT
             ================================== */

          const used =
            purchase.get(
              "revisionsUsed"
            ) ?? 0;

          const limit =
            purchase.get(
              "revisionLimit"
            ) ?? 4;

          if (
            !Number.isSafeInteger(used) ||

            used < 0 ||

            round !== used + 1 ||

            !Number.isSafeInteger(limit) ||

            limit < 0 ||

            limit > 4
          ) {
            return finish(
              "held",
              "allowance_changed"
            );
          }

          if (used >= limit) {
            return finish(
              "limit_reached",
              "no_rounds"
            );
          }

          /* ==================================
             RECHECK CURRENT RESTRICTIONS
             ================================== */

          const rules =
            guard.get("rules") ?? [];

          if (
            !Array.isArray(rules) ||

            rules.some(
              r =>
                typeof r?.phrase !== "string" ||

                !r.phrase.trim() ||

                ![
                  "review",
                  "block"
                ].includes(r.action)
            )
          ) {
            return finish(
              "held",
              "invalid_rules"
            );
          }

          const check = inspect(
            notes,
            rules
          );

          const guardVersion =
            guard.get("version") ?? 0;

          const now = Date.now();

          /* VERIFY CLAIM HAS NOT EXPIRED */

          if (
            id &&
            data.leaseUntil <= now
          ) {
            return {
              state: "lost"
            };
          }

          /* ==================================
             RECORD SECURITY DECISIONS
             ================================== */

          if (check.action !== "allow") {
            tx.create(
              db.collection(
                "coreGuardEvents"
              ).doc(),

              {
                ...check,

                uid: owner,

                stage:
                  "revision_verification",

                reviewId: row.id,

                at: now,

                version: guardVersion
              }
            );

            return finish(
              check.action === "block"
                ? "blocked"
                : "held",

              "policy"
            );
          }

          /* ==================================
             COMPLETE PACKAGE VERIFICATION
             ================================== */

          if (id) {
            if (!count) {
              return finish(
                attempts >= 3
                  ? "held"
                  : "queued",

                "package_check_failed"
              );
            }

            tx.update(
              row.ref,
              {
                status: "verified",

                sourceFileCount: count,

                verifiedAt: now,

                guardVersion,

                token: null,

                leaseUntil: null,

                updated: now,

                reason: null
              }
            );

            return {
              state: "verified"
            };
          }

          /* ==================================
             CLAIM REVISION FOR PROCESSING
             ================================== */

          tx.update(
            row.ref,
            {
              status: "verifying",

              token,

              leaseUntil:
                now + 120000,

              attempts:
                attempts + 1,

              updated: now,

              reason: null
            }
          );

          return {
            state: "claimed",

            id: row.id,

            job,

            owner,

            project,

            sourceReceipt
          };
        }
      );
    }

    /* ========================================
       CLAIM NEXT AVAILABLE REVISION
       ======================================== */

    const claim = await step();

    if (
      !("id" in claim) ||
      !claim.id
    ) {
      return reply(
        claim.state
      );
    }

    /* ========================================
       READ AND VERIFY ORIGINAL WEBSITE PACKAGE
       ======================================== */

    let count = 0;

    try {
      const files =
        await readDemoPackage(
          db,

          claim.job,

          {
            owner: claim.owner,

            project: claim.project,

            mode
          },

          claim.sourceReceipt
        );

      count = files.size;
    } catch {
      // A failed source verification must
      // never authorise AI regeneration.
    }

    /* ========================================
       SAVE FINAL VERIFICATION RESULT
       ======================================== */

    return reply(
      (
        await step(
          claim.id,
          count
        )
      ).state
    );
  } catch {
    return reply(
      "verification_unavailable",
      503
    );
  }
}
