import "server-only";

import {
  createHash
} from "node:crypto";

import type {
  Firestore
} from "firebase-admin/firestore";

import {
  architecture
} from "./architecture";

import {
  runNextTask,
  type Handlers
} from "./coreTasks";

import {
  enabled
} from "./engineQueue";

import {
  expired
} from "./coreRecovery";

import {
  checkPreviewWorker,
  isPreviewJob
} from "./previewWorkerAccess";

/* ==========================================
   STOCKAI-PRO
   WEBSITE ARCHITECTURE DESIGN WORKER
   ========================================== */

export function designHandler(
  db: Firestore,
  id: string,
  token: string
): NonNullable<Handlers["design"]> {
  return async ({
    signal,
    operation,
    build,
    receipts,
    advice
  }) => {
    const scope = build.scope;

    if (
      !scope ||
      scope.quoteId !== id ||
      operation !== id + ":design" ||
      !receipts.plan ||
      signal.aborted
    ) {
      throw Error("Invalid design task");
    }

    const {
      owner,
      project,
      mode
    } = scope;

    const job = db
      .collection("coreBuildJobs")
      .doc(id);

    const ref = job
      .collection("artifacts")
      .doc("architecture-v1");

    return db.runTransaction(
      async tx => {
        const [
          j,
          task,
          plan,
          q,
          agreement,
          purchase,
          flags,
          old
        ] = await tx.getAll(
          job,

          job.collection("tasks")
            .doc("design"),

          job.collection("tasks")
            .doc("plan"),

          db.doc("coreQuotes/" + id),

          db.doc("coreAgreements/" + id),

          db.doc(
            "appBuilderPurchases/" + project
          ),

          db.doc("settings/coreEngines"),

          ref
        );

        /* ==================================
           VERIFY ACTIVE DEVELOPMENT TASK
           ================================== */

        if (
          signal.aborted ||

          j.get("status") !== "running" ||

          j.get("token") !== token ||

          j.get("active.stage") !== "design" ||

          !task.get("lease") ||

          j.get("active.lease") !==
            task.get("lease") ||

          task.get("status") !== "running" ||

          task.get("operation") !== operation ||

          expired(
            j.get("updated"),
            j.get("active.deadline")
          ) ||

          plan.get("status") !== "completed" ||

          plan.get("receipt") !== receipts.plan ||

          j.get(
            "workflow.receipts.plan"
          ) !== receipts.plan ||

          !enabled(
            flags.data() ?? {},
            build.engine
          )
        ) {
          throw Error("Expired design task");
        }

        /* ==================================
           VERIFY PREVIEW AUTHORISATION
           ================================== */

        const preview = isPreviewJob(j)
          ? await checkPreviewWorker(
              db,
              tx,
              j
            )
          : null;

        if (preview) {
          if (
            preview.owner !== owner ||

            preview.project !== project ||

            mode !== "live" ||

            scope.delivery !== "demo" ||

            build.finance
          ) {
            throw Error(
              "Invalid preview scope"
            );
          }

        } else if (
          agreement.get("owner") !== owner ||

          agreement.get(
            "receipt.project"
          ) !== project ||

          agreement.get("paymentStatus") !== (
            mode === "test"
              ? "test_only"
              : "verified"
          ) ||

          purchase.get("ownerUid") !== owner ||

          purchase.get("mode") !== mode ||

          purchase.get("quoteId") !== id
        ) {
          throw Error("Agreement mismatch");
        }

        /* ==================================
           RETRIEVE APPROVED DEVELOPMENT TERMS
           ================================== */

        const terms = preview
          ? preview.terms
          : agreement.get("terms");

        const fingerprint = preview
          ? preview.fingerprint
          : agreement.get("fingerprint");

        if (
          terms?.id !== id ||

          terms.mode !== mode ||

          terms.engine !== build.engine ||

          q.get("customer") !== owner ||

          q.get("briefVersion") !==
            terms.version ||

          q.get("briefFingerprint") !==
            fingerprint ||

          q.get("engine") !== build.engine ||

          ![
            "approved",
            "automatic"
          ].includes(q.get("status")) ||

          terms.price !==
            j.get("pricing.total") ||

          terms.monthly !==
            j.get("pricing.monthly")
        ) {
          throw Error("Agreement mismatch");
        }

        /* ==================================
           RETRIEVE ORIGINAL CONFIRMED BRIEF
           ================================== */

        const source = await tx.get(
          db.collection("customers")
            .doc(owner)
            .collection("interviews")
            .doc("scope")
            .collection("versions")
            .doc(String(terms.version))
        );

        const rows =
          q.get("breakdown");

        const expected =
          terms.engine === "website"

            ? terms.scope +
              "\nConfirmed website: " +
              terms.pages +
              " pages, domain: " +
              terms.domain

            : terms.scope;

        if (
          scope.brief !== expected ||

          j.get("scope.brief") !== expected
        ) {
          throw Error("Brief changed");
        }

        /* ==================================
           VERIFY QUOTED DEVELOPMENT MODULES
           ================================== */

        if (
          source.get("owner") !== owner ||

          source.get("fingerprint") !==
            fingerprint ||

          source.get("scope") !== terms.scope ||

          source.get("version") !==
            terms.version ||

          !Array.isArray(rows) ||

          rows.length !== terms.lines.length ||

          rows.some(
            (row, i) =>
              row.label !==
                terms.lines[i].label ||

              terms.lines[i].price !==
                j.get("pricing.prices")[i]
          )
        ) {
          throw Error(
            "Quoted modules changed"
          );
        }

        /* ==================================
           GENERATE WEBSITE ARCHITECTURE
           ================================== */

        const design = architecture({
          brief:
            source.data() as Parameters<
              typeof architecture
            >[0]["brief"],

          quoted:
            rows.map(row => row.id),

          pages:
            terms.pages,

          domain:
            terms.domain,

          finance:
            build.finance?.selected ?? [],

          advice
        });

        /* ==================================
           CREATE ARCHITECTURE FINGERPRINT
           ================================== */

        const payload = {
          owner,
          project,
          mode,
          quoteId: id,
          operation,
          design
        };

        const digest = createHash("sha256")
          .update(JSON.stringify(payload))
          .digest("hex");

        if (
          signal.aborted ||

          (
            preview &&
            preview.expires <= Date.now()
          )
        ) {
          throw Error("Cancelled");
        }

        /* ==================================
           PRESERVE EXISTING ARCHITECTURE
           ================================== */

        if (old.exists) {
          if (
            old.get("digest") !== digest
          ) {
            throw Error("Design changed");
          }

        } else {
          tx.create(
            ref,

            {
              ...payload,

              digest,

              created: Date.now()
            }
          );
        }

        /* ==================================
           IDENTIFY REQUIRED MANUAL REVIEW
           ================================== */

        if (design.needsReview) {
          return {
            ok: false as const,

            retryable: false,

            reason:
              "Architecture review required. " +
              design.checks[0]
          };
        }

        /* RETURN ARCHITECTURE RECEIPT */

        return {
          ok: true as const,

          receipt:
            "architecture-v1-" + digest
        };
      }
    );
  };
}

/* ==========================================
   TRUSTED DESIGN WORKER ENTRY POINT
   ========================================== */

export function runDesignStep(
  db: Firestore,
  id: string,
  token: string
) {
  return runNextTask(
    db,

    id,

    token,

    {
      design: designHandler(
        db,
        id,
        token
      )
    }
  );
}
