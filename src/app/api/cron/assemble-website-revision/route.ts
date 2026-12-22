import { database } from "@/lib/store";

import { validId } from "@/lib/engineQueue";

import { safeId } from "@/lib/projectFinance";

import {
  access,
  hash
} from "@/lib/previewAccess.mjs";

import {
  inspect
} from "@/lib/buildGuard";

import {
  readDemoPackage
} from "@/lib/packageWorker";

import {
  assembleRevision,
  type Replacement
} from "@/lib/websiteRevisionSource";

export const dynamic = "force-dynamic";

export const runtime = "nodejs";

export const maxDuration = 90;

function reply(
  state: string,
  status = 200
) {
  return Response.json(
    { state },
    {
      status,

      headers: {
        "Cache-Control": "no-store"
      }
    }
  );
}

/* ==========================================
   WEBSITE REVISION ASSEMBLY WORKER
   ========================================== */

export async function GET(req: Request) {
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

  const mode = new URL(
    req.url
  ).searchParams.get("mode");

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

    /* ========================================
       FIND COMPLETED GENERATION REQUEST
       ======================================== */

    const [item] = (
      await db
        .collection(
          "coreWebsiteRevisions"
        )
        .where(
          "mode",
          "==",
          mode
        )
        .where(
          "status",
          "==",
          "generated"
        )
        .orderBy(
          "updated"
        )
        .limit(1)
        .get()
    ).docs;

    if (!item) {
      return reply("idle");
    }

    const {
      ref,
      id
    } = item;

    const {
      owner,
      project,
      job,
      sourceReceipt,
      notesHash,
      planningRun,
      changes,
      generatedCount,
      round,
      sourceFileCount
    } = item.data();

    /* ========================================
       VERIFY REVISION IDENTITY
       ======================================== */

    const identityOK =
      validId(job) &&

      safeId(owner) &&

      safeId(project) &&

      safeId(planningRun) &&

      item.get("reviewId") === id &&

      typeof sourceReceipt === "string" &&

      /^package-v1-[a-f0-9]{64}$/.test(
        sourceReceipt
      ) &&

      id === hash(
        JSON.stringify([
          mode,
          owner,
          project,
          job,
          sourceReceipt
        ])
      );

    /* ========================================
       RETRIEVE ORIGINAL WEBSITE PACKAGE
       ======================================== */

    const files = identityOK

      ? await readDemoPackage(
          db,

          job,

          {
            owner,
            project,
            mode
          },

          sourceReceipt
        ).catch(
          () => null
        )

      : null;

    /* ========================================
       TRANSACTIONAL WEBSITE ASSEMBLY
       ======================================== */

    const state =
      await db.runTransaction(
        async tx => {
          const [
            row,
            flags,
            platform,
            guard
          ] = await tx.getAll(
            ref,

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

          /* PREVENT CONCURRENT REPLACEMENT */

          if (
            !row.updateTime?.isEqual(
              item.updateTime
            )
          ) {
            return "superseded";
          }

          /* PLATFORM OPERATIONAL CONTROLS */

          if (
            flags.get("core") !== true ||

            flags.get("website") !== true ||

            platform.get("maintenance") === true ||

            platform.get("demosPaused") === true
          ) {
            return "paused";
          }

          /* SAFE PROCESSING HOLD */

          function hold(
            reason: string
          ) {
            tx.update(
              ref,
              {
                status: "held",

                reason,

                updated: Date.now()
              }
            );

            return "held";
          }

          /* ==================================
             VALIDATE REVISION COMPLETENESS
             ================================== */

          if (
            !identityOK ||

            !Array.isArray(changes) ||

            !changes.length ||

            changes.length > 512 ||

            changes.length !==
              generatedCount
          ) {
            return hold(
              "invalid_revision"
            );
          }

          /* ORIGINAL SOURCE RECOVERY */

          if (!files) {
            const attempts =
              row.get(
                "assemblyAttempts"
              ) ?? 0;

            if (
              !Number.isSafeInteger(attempts) ||

              attempts < 0 ||

              attempts >= 2
            ) {
              return hold(
                "source_read_failed"
              );
            }

            tx.update(
              ref,
              {
                assemblyAttempts:
                  attempts + 1,

                updated: Date.now()
              }
            );

            return "retry";
          }

          if (
            files.size !== sourceFileCount
          ) {
            return hold(
              "source_count_changed"
            );
          }

          /* ==================================
             CREATE SEPARATE WEBSITE CANDIDATE
             ================================== */

          const candidate = ref
            .collection(
              "candidates"
            )
            .doc(planningRun);

          const [
            review,
            plan,
            purchase,
            build,
            prior
          ] = await tx.getAll(
            db.doc(
              "coreWebsiteReviews/" +
              id
            ),

            ref.collection(
              "planningRuns"
            ).doc(planningRun),

            db.doc(
              "appBuilderPurchases/" +
              project
            ),

            db.doc(
              "coreBuildJobs/" +
              job
            ),

            candidate
          );

          /* ==================================
             VERIFY CURRENT WEBSITE ACCESS
             ================================== */

          const preview = await access(
            db,
            tx,
            job,
            owner
          );

          const base = build.get(
            "workflow.receipts.generate"
          );

          if (
            prior.exists ||

            !preview ||

            preview.receipt !== sourceReceipt ||

            preview.project !== project ||

            preview.mode !== mode ||

            typeof base !== "string" ||

            !/^source-v1-[a-f0-9]{64}$/.test(
              base
            )
          ) {
            return hold(
              "source_or_candidate_conflict"
            );
          }

          /* ==================================
             VERIFY CUSTOMER AND PLAN RECORDS
             ================================== */

          const notes =
            review.get("notes");

          const same = (
            s: FirebaseFirestore.DocumentSnapshot
          ) =>
            s.get("owner") === owner &&

            s.get("job") === job &&

            s.get("mode") === mode &&

            s.get("project") === project;

          if (
            !same(review) ||

            !same(plan) ||

            review.get("state") !==
              "changes_requested" ||

            review.get("receipt") !==
              sourceReceipt ||

            typeof notes !== "string" ||

            hash(notes) !== notesHash ||

            plan.get("notesHash") !==
              notesHash ||

            plan.get("sourceReceipt") !==
              sourceReceipt ||

            plan.get("valid") !== true ||

            plan.get("outcome") !== "planned"
          ) {
            return hold(
              "review_or_plan_changed"
            );
          }

          /* ==================================
             CONFIRM REVISION ENTITLEMENT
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

            limit > 4 ||

            used >= limit
          ) {
            return hold(
              "allowance_changed"
            );
          }

          /* ==================================
             RECHECK CONTENT RESTRICTIONS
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
            ) ||

            inspect(
              notes,
              rules
            ).action !== "allow"
          ) {
            return hold(
              "policy_review"
            );
          }

          /* ==================================
             RETRIEVE GENERATED REPLACEMENTS
             ================================== */

          const parts = await tx.get(
            ref.collection(
              "replacements"
            ).limit(
              changes.length + 1
            )
          );

          if (
            parts.size !== changes.length
          ) {
            return hold(
              "replacement_count"
            );
          }

          const ordered = parts.docs.sort(
            (a, b) =>
              Number(a.id) -
              Number(b.id)
          );

          const seen = new Set<string>();

          /* VERIFY EACH REPLACEMENT IDENTITY */

          for (
            const [
              i,
              part
            ] of ordered.entries()
          ) {
            const run =
              part.get("generationRun");

            if (
              part.id !== String(i) ||

              part.get("index") !== i ||

              part.get("planningRun") !==
                planningRun ||

              part.get("sourceReceipt") !==
                sourceReceipt ||

              !safeId(run) ||

              seen.has(run)
            ) {
              return hold(
                "replacement_identity"
              );
            }

            seen.add(run);
          }

          /* ==================================
             RETRIEVE GENERATION AUDIT RECORDS
             ================================== */

          const runs = await tx.getAll(
            ...ordered.map(
              p =>
                ref.collection(
                  "generationRuns"
                ).doc(
                  p.get("generationRun")
                )
            )
          );

          const replacements:
            Replacement[] = [];

          /* VALIDATE ALL GENERATED FILES */

          for (
            const [
              i,
              part
            ] of ordered.entries()
          ) {
            const run = runs[i];

            if (
              !same(run) ||

              run.get("index") !== i ||

              run.get("valid") !== true ||

              run.get("outcome") !==
                "generated" ||

              run.get("sourceReceipt") !==
                sourceReceipt ||

              run.get("requestId") !==
                part.get("requestId")
            ) {
              return hold(
                "generation_mismatch"
              );
            }

            replacements.push(
              part.data() as Replacement
            );
          }

          /* ==================================
             ASSEMBLE AND INSPECT WEBSITE
             ================================== */

          let result;

          try {
            result = assembleRevision(
              {
                files,

                changes,

                sourceReceipt,

                rules
              },

              replacements
            );
          } catch {
            return hold(
              "source_inspection_failed"
            );
          }

          /* ==================================
             GENERATE TESTING FINGERPRINT
             ================================== */

          const entries = [
            ...result.files
          ];

          const digest = hash(
            JSON.stringify([
              base,

              entries
            ])
          );

          /* ==================================
             PREPARE WEBSITE STORAGE MANIFEST
             ================================== */

          const buffers: Buffer[] = [];

          const manifest = entries.map(
            ([path, source]) => {
              const bytes =
                Buffer.from(source);

              buffers.push(bytes);

              return {
                path,

                size: bytes.length
              };
            }
          );

          const data =
            Buffer.concat(buffers);

          const chunkSize = 400000;

          const count = Math.ceil(
            data.length / chunkSize
          );

          /* ==================================
             SAVE WEBSITE SOURCE IN CHUNKS
             ================================== */

          for (
            let i = 0;

            i < count;

            i++
          ) {
            tx.create(
              candidate
                .collection("chunks")
                .doc(String(i)),

              {
                data: data.subarray(
                  i * chunkSize,

                  (i + 1) * chunkSize
                )
              }
            );
          }

          /* ==================================
             SAVE COMPLETE CANDIDATE METADATA
             ================================== */

          const now = Date.now();

          tx.create(
            candidate,
            {
              owner,

              project,

              job,

              mode,

              sourceReceipt,

              planningRun,

              notesHash,

              round,

              base,

              digest,

              revisionDigest:
                result.digest,

              manifest,

              count,

              bytes:
                data.length,

              created: now
            }
          );

          /* ==================================
             RELEASE TO ISOLATED QUALITY CHECKS
             ================================== */

          tx.update(
            ref,
            {
              status: "assembled",

              candidateId:
                planningRun,

              candidateDigest:
                digest,

              updated: now,

              reason: null
            }
          );

          return "assembled";
        }
      );

    return reply(state);
  } catch {
    return reply(
      "assembly_unavailable",
      503
    );
  }
}
