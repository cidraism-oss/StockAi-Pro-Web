
import {
  FieldPath
} from "firebase-admin/firestore";

import {
  database
} from "@/lib/store";

import {
  access,
  hash
} from "@/lib/previewAccess.mjs";

import {
  inspect
} from "@/lib/buildGuard";

import {
  validId
} from "@/lib/engineQueue";

import {
  safeId
} from "@/lib/projectFinance";

export const dynamic = "force-dynamic";

export const runtime = "nodejs";

function reply(
  body: object,
  status = 200
) {
  return Response.json(
    body,
    {
      status,

      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}

/* ==========================================
   AUTOMATED WEBSITE REVISION QUEUE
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
    return reply({}, 401);
  }

  try {
    const db = database();

    const cursor = db.doc(
      "coreWorkerState/websiteRevisions"
    );

    const result =
      await db.runTransaction(
        async tx => {
          /* ==================================
             PLATFORM AND SECURITY SETTINGS
             ================================== */

          const [
            state,
            guard,
            flags,
            platform
          ] = await tx.getAll(
            cursor,

            db.doc(
              "settings/buildGuard"
            ),

            db.doc(
              "settings/coreEngines"
            ),

            db.doc(
              "settings/platform"
            )
          );

          if (
            flags.get("core") !== true ||
            flags.get("website") !== true ||
            platform.get("maintenance") === true ||
            platform.get("demosPaused") === true
          ) {
            return {
              paused: true,
              queued: 0
            };
          }

          /* ==================================
             VALIDATE CUSTOM RESTRICTIONS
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
                  "block",
                  "review"
                ].includes(r.action)
            )
          ) {
            throw Error(
              "Invalid restrictions"
            );
          }

          /* ==================================
             COLLECT CUSTOMER REVISION REQUESTS
             ================================== */

          const after =
            state.get("after");

          const query = db
            .collection(
              "coreWebsiteReviews"
            )
            .where(
              "state",
              "==",
              "changes_requested"
            )
            .orderBy(
              FieldPath.documentId()
            );

          const page = await tx.get(
            (
              after
                ? query.startAfter(after)
                : query
            ).limit(10)
          );

          const pending = [];

          let skipped = 0;

          let deferred = 0;

          let invalid = 0;

          /* ==================================
             VALIDATE EACH REVISION
             ================================== */

          for (const review of page.docs) {
            const {
              job,
              owner,
              project,
              mode,
              receipt,
              notes
            } = review.data();

            if (
              !validId(job) ||

              !safeId(owner) ||

              !safeId(project) ||

              ![
                "live",
                "test"
              ].includes(mode) ||

              typeof receipt !== "string" ||

              !/^package-v1-[a-f0-9]{64}$/.test(
                receipt
              ) ||

              typeof notes !== "string" ||

              !notes.trim() ||

              notes.length > 3000 ||

              review.id !== hash(
                JSON.stringify([
                  mode,
                  owner,
                  project,
                  job,
                  receipt
                ])
              )
            ) {
              invalid++;

              continue;
            }

            /* =================================
               DUPLICATE PROCESSING PROTECTION
               ================================= */

            const ref = db.doc(
              "coreWebsiteRevisions/" +
              review.id
            );

            if (
              (await tx.get(ref)).exists
            ) {
              skipped++;

              continue;
            }

            /* =================================
               VERIFY WEBSITE OWNERSHIP
               ================================= */

            const preview = await access(
              db,
              tx,
              job,
              owner
            );

            if (
              !preview ||

              preview.receipt !== receipt ||

              preview.project !== project ||

              preview.mode !== mode
            ) {
              deferred++;

              continue;
            }

            /* =================================
               VERIFY REVISION ALLOWANCE
               ================================= */

            const purchase = await tx.get(
              db.doc(
                "appBuilderPurchases/" +
                project
              )
            );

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

              !Number.isSafeInteger(limit) ||

              limit < 0 ||

              limit > 4
            ) {
              invalid++;

              continue;
            }

            /* =================================
               EXISTING BUILD GUARD SCREENING
               ================================= */

            const check = inspect(
              notes,
              rules
            );

            const status =
              check.action === "block"

                ? "blocked"

                : check.action === "review"

                  ? "held"

                  : used >= limit

                    ? "limit_reached"

                    : "queued";

            /* =================================
               PREPARE REVISION RECORD
               ================================= */

            pending.push({
              ref,

              check,

              item: {
                reviewId: review.id,

                owner,

                project,

                job,

                mode,

                sourceReceipt: receipt,

                notesHash: hash(notes),

                status,

                round: used + 1,

                attempts: 0,

                guardVersion:
                  guard.get("version") ?? 0
              }
            });
          }

          /* ==================================
             CREATE REVISION QUEUE RECORDS
             ================================== */

          const now = Date.now();

          let queued = 0;

          for (
            const {
              ref,
              check,
              item
            } of pending
          ) {
            tx.create(
              ref,
              {
                ...item,

                created: now,

                updated: now
              }
            );

            if (
              item.status === "queued"
            ) {
              queued++;
            }

            /* RECORD RESTRICTED REQUESTS */

            if (
              check.action !== "allow"
            ) {
              tx.create(
                db.collection(
                  "coreGuardEvents"
                ).doc(),

                {
                  ...check,

                  uid: item.owner,

                  stage: "website_revision",

                  reviewId: item.reviewId,

                  at: now,

                  version: item.guardVersion
                }
              );
            }
          }

          /* ==================================
             WORKER PROGRESS AND PAGINATION
             ================================== */

          const summary = {
            scanned: page.size,

            queued,

            skipped,

            deferred,

            invalid,

            unqueued:
              pending.length - queued,

            wrapped:
              page.size < 10
          };

          tx.set(
            cursor,
            {
              ...summary,

              at: now,

              after:
                summary.wrapped
                  ? ""
                  : page.docs[9].id
            }
          );

          return summary;
        }
      );

    return reply(result);
  } catch {
    return reply(
      {
        error: "Revision queue unavailable."
      },
      503
    );
  }
}
