import {
  FieldPath
} from "firebase-admin/firestore";

import {
  database
} from "@/lib/store";

import {
  inspect
} from "@/lib/buildGuard";

import {
  revisionInput,
  validRules
} from "@/lib/revisionInput";

export const dynamic = "force-dynamic";

export const runtime = "nodejs";

/* ==========================================
   STOCKAI CORE
   AUTOMATED WEBSITE REVISION QUEUE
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
        "Cache-Control": "no-store"
      }
    }
  );
}

export async function GET(
  req: Request
) {
  const secret = process.env.CRON_SECRET;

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

    const result = await db.runTransaction(
      async (tx) => {
        /* ====================================
           PLATFORM AND SECURITY SETTINGS
           ==================================== */

        const [
          state,
          guard,
          flags,
          platform
        ] = await tx.getAll(
          cursor,

          db.doc("settings/buildGuard"),

          db.doc("settings/coreEngines"),

          db.doc("settings/platform")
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

        /* Validate custom restrictions */

        const rules = guard.get("rules") ?? [];

        if (!validRules(rules)) {
          throw Error("Invalid restrictions");
        }

        /* ====================================
           COLLECT CUSTOMER REVISION REQUESTS
           ==================================== */

        const after = state.get("after");

        const query = db
          .collection("coreWebsiteReviews")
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

        /* ====================================
           VALIDATE EACH REVISION REQUEST
           ==================================== */

        for (const review of page.docs) {
          if (
            !/^[a-f0-9]{64}$/.test(review.id)
          ) {
            invalid++;
            continue;
          }

          const ref = db.doc(
            "coreWebsiteRevisions/" + review.id
          );

          /* Prevent duplicate processing */

          if ((await tx.get(ref)).exists) {
            skipped++;
            continue;
          }

          /* Verify ownership and allowance */

          const input = await revisionInput(
            db,
            tx,
            review
          );

          if (!input) {
            deferred++;
            continue;
          }

          const {
            notes,
            item,
            allowed
          } = input;

          /* Screen customer instructions */

          const check = inspect(
            notes,
            rules
          );

          const status =
            check.action === "block"
              ? "blocked"
              : check.action === "review"
                ? "held"
                : !allowed
                  ? "limit_reached"
                  : "queued";

          pending.push({
            ref,

            check,

            item: {
              ...item,

              status,

              attempts: 0,

              guardVersion:
                guard.get("version") ?? 0
            }
          });
        }

        /* ====================================
           CREATE REVISION QUEUE RECORDS
           ==================================== */

        const now = Date.now();

        let queued = 0;

        for (const {
          ref,
          check,
          item
        } of pending) {
          tx.create(ref, {
            ...item,

            created: now,

            updated: now
          });

          if (item.status === "queued") {
            queued++;
          }

          /* Record restricted requests */

          if (check.action !== "allow") {
            tx.create(
              db.collection("coreGuardEvents")
                .doc(),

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

        /* ====================================
           WORKER PROGRESS AND PAGINATION
           ==================================== */

        const summary = {
          scanned: page.size,

          queued,

          skipped,

          deferred,

          invalid,

          unqueued: pending.length - queued,

          wrapped: page.size < 10
        };

        tx.set(cursor, {
          ...summary,

          at: now,

          after: summary.wrapped
            ? ""
            : page.docs[9].id
        });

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
