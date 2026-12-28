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
  revisionInput,
  validRules,
  readRevisionInput
} from "@/lib/revisionInput";

export const dynamic = "force-dynamic";

export const runtime = "nodejs";

/* ==========================================
   STOCKAI CORE
   WEBSITE REVISION VERIFICATION WORKER
   ========================================== */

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

export async function GET(
  req: Request
) {
  const secret = process.env.CRON_SECRET;

  if (
    !secret ||

    req.headers.get("authorization") !==
      "Bearer " + secret
  ) {
    return reply("unauthorized", 401);
  }

  const mode = new URL(
    req.url
  ).searchParams.get("mode");

  if (
    mode !== "test" &&
    mode !== "live"
  ) {
    return reply("invalid_mode", 400);
  }

  try {
    const db = database();

    const queue = db
      .collection("coreWebsiteRevisions")
      .where("mode", "==", mode);

    const token = randomUUID();

    /* ======================================
       TRANSACTIONAL WORKER CONTROL
       ====================================== */

    async function step(
      id?: string,
      count?: number
    ) {
      return db.runTransaction(
        async (tx) => {
          const [
            flags,
            platform,
            guard
          ] = await tx.getAll(
            db.doc("settings/coreEngines"),

            db.doc("settings/platform"),

            db.doc("settings/buildGuard")
          );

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
                  "coreWebsiteRevisions/" + id
                )
              )
            : (
                (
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
                      .orderBy("leaseUntil")
                      .limit(1)
                  )
                ).docs[0] ??

                (
                  await tx.get(
                    queue
                      .where(
                        "status",
                        "==",
                        "queued"
                      )
                      .orderBy("updated")
                      .limit(1)
                  )
                ).docs[0]
              );

          const data = row?.data();

          if (!data) {
            return {
              state: id ? "lost" : "idle"
            };
          }

          const {
            job,
            owner,
            project,
            sourceReceipt,
            attempts
          } = data;

          /* Verify worker ownership */

          if (
            id &&
            (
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
            tx.update(row.ref, {
              status: state,

              reason,

              token: null,

              leaseUntil: null,

              updated: Date.now()
            });

            return {
              state
            };
          }

          /* Verify revision record */

          if (
            data.mode !== mode ||

            !/^[a-f0-9]{64}$/.test(row.id) ||

            !Number.isSafeInteger(attempts) ||

            attempts < 0 ||

            (!id && attempts >= 3)
          ) {
            return finish(
              "held",
              "invalid_record_or_retry_limit"
            );
          }

          /* ==================================
             RETRIEVE CUSTOMER REVIEW
             ================================== */

          const review = await tx.get(
            db.doc(
              "coreWebsiteReviews/" + row.id
            )
          );

          const input = await revisionInput(
            db,
            tx,
            review,
            row
          );

          if (!input) {
            return finish(
              "held",
              "review_or_source_changed"
            );
          }

          if (!input.allowed) {
            return finish(
              "limit_reached",
              "no_rounds"
            );
          }

          const {
            notes
          } = input;

          /* ==================================
             RECHECK CURRENT RESTRICTIONS
             ================================== */

          const rules = guard.get("rules") ?? [];

          if (!validRules(rules)) {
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
              db.collection("coreGuardEvents")
                .doc(),

              {
                ...check,

                uid: owner,

                stage: "revision_verification",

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

            tx.update(row.ref, {
              status: "verified",

              sourceFileCount: count,

              verifiedAt: now,

              guardVersion,

              token: null,

              leaseUntil: null,

              updated: now,

              reason: null
            });

            return {
              state: "verified"
            };
          }

          /* ==================================
             CLAIM REVISION FOR PROCESSING
             ================================== */

          tx.update(row.ref, {
            status: "verifying",

            token,

            leaseUntil: now + 120000,

            attempts: attempts + 1,

            updated: now,

            reason: null
          });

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

    /* ======================================
       CLAIM NEXT AVAILABLE REVISION
       ====================================== */

    const claim = await step();

    if (
      !("id" in claim) ||
      !claim.id
    ) {
      return reply(claim.state);
    }

    /* ======================================
       VERIFY CURRENT WEBSITE SOURCE
       ====================================== */

    let count = 0;

    try {
      const files = await readRevisionInput(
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

    /* ======================================
       SAVE FINAL VERIFICATION RESULT
       ====================================== */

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
