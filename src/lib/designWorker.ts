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

export function designHandler(
  db: Firestore,

  id: string,

  token: string
): NonNullable<
  Handlers["design"]
> {
  return async ({
    signal,

    operation,

    build,

    receipts,

    advice
  }) => {
    const scope =
      build.scope;

    if (
      !scope ||

      scope.quoteId !== id ||

      operation !==
        id + ":design" ||

      !receipts.plan ||

      signal.aborted
    ) {
      throw Error(
        "Invalid design task"
      );
    }

    const {
      owner,

      project,

      mode
    } = scope;

    const job = db.collection(
      "coreBuildJobs"
    ).doc(id);

    const ref = job.collection(
      "artifacts"
    ).doc(
      "architecture-v1"
    );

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

          job.collection(
            "tasks"
          ).doc("design"),

          job.collection(
            "tasks"
          ).doc("plan"),

          db.collection(
            "coreQuotes"
          ).doc(id),

          db.collection(
            "coreAgreements"
          ).doc(id),

          db.collection(
            "appBuilderPurchases"
          ).doc(project),

          db.doc(
            "settings/coreEngines"
          ),

          ref
        );

        if (
          signal.aborted ||

          j.get("status") !==
            "running" ||

          j.get("token") !==
            token ||

          j.get("active.stage") !==
            "design" ||

          !task.get("lease") ||

          j.get("active.lease") !==
            task.get("lease") ||

          task.get("status") !==
            "running" ||

          task.get("operation") !==
            operation ||

          expired(
            j.get("updated"),

            j.get("active.deadline")
          ) ||

          plan.get("status") !==
            "completed" ||

          plan.get("receipt") !==
            receipts.plan ||

          j.get(
            "workflow.receipts.plan"
          ) !== receipts.plan ||

          !enabled(
            flags.data() ?? {},

            build.engine
          )
        ) {
          throw Error(
            "Expired design task"
          );
        }

        const terms =
          agreement.get("terms");

        const payment =
          agreement.get(
            "paymentStatus"
          );

        const fingerprint =
          agreement.get(
            "fingerprint"
          );

        if (
          agreement.get(
            "owner"
          ) !== owner ||

          agreement.get(
            "receipt.project"
          ) !== project ||

          terms?.id !== id ||

          terms.mode !== mode ||

          terms.engine !==
            build.engine ||

          (
            mode === "test"

              ? payment !== "test_only"

              : payment !== "verified"
          ) ||

          purchase.get(
            "ownerUid"
          ) !== owner ||

          purchase.get(
            "mode"
          ) !== mode ||

          purchase.get(
            "quoteId"
          ) !== id ||

          q.get(
            "customer"
          ) !== owner ||

          q.get(
            "briefVersion"
          ) !== terms.version ||

          q.get(
            "briefFingerprint"
          ) !== fingerprint ||

          q.get(
            "engine"
          ) !== build.engine ||

          ![
            "approved",

            "automatic"
          ].includes(
            q.get("status")
          ) ||

          terms.price !==
            j.get("pricing.total") ||

          terms.monthly !==
            j.get("pricing.monthly")
        ) {
          throw Error(
            "Agreement mismatch"
          );
        }

        const source =
          await tx.get(
            db.collection(
              "customers"
            )
              .doc(owner)

              .collection(
                "interviews"
              )
              .doc("scope")

              .collection(
                "versions"
              )
              .doc(
                String(
                  terms.version
                )
              )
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

          j.get(
            "scope.brief"
          ) !== expected
        ) {
          throw Error(
            "Brief changed"
          );
        }

        if (
          source.get(
            "owner"
          ) !== owner ||

          source.get(
            "fingerprint"
          ) !== fingerprint ||

          source.get(
            "scope"
          ) !== terms.scope ||

          source.get(
            "version"
          ) !== terms.version ||

          !Array.isArray(rows) ||

          rows.length !==
            terms.lines.length ||

          rows.some(
            (
              row,

              i
            ) =>
              row.label !==
                terms.lines[i].label ||

              terms.lines[i].price !==
                j.get(
                  "pricing.prices"
                )[i]
          )
        ) {
          throw Error(
            "Quoted modules changed"
          );
        }

        const design =
          architecture({
            brief:
              source.data() as
                Parameters<
                  typeof architecture
                >[0]["brief"],

            quoted:
              rows.map(
                row => row.id
              ),

            pages:
              terms.pages,

            domain:
              terms.domain,

            finance:
              build.finance?.selected ??
              [],

            advice
          });

        const payload = {
          owner,

          project,

          mode,

          quoteId: id,

          operation,

          design
        };

        const digest =
          createHash("sha256")
            .update(
              JSON.stringify(payload)
            )
            .digest("hex");

        if (signal.aborted) {
          throw Error(
            "Cancelled"
          );
        }

        if (old.exists) {
          if (
            old.get(
              "digest"
            ) !== digest
          ) {
            throw Error(
              "Design changed"
            );
          }
        } else {
          tx.create(
            ref,

            {
              ...payload,

              digest,

              created:
                Date.now()
            }
          );
        }

        if (design.needsReview) {
          return {
            ok: false as const,

            retryable: false,

            reason:
              "Architecture review required. " +

              design.checks[0]
          };
        }

        return {
          ok: true as const,

          receipt:
            "architecture-v1-" +
            digest
        };
      }
    );
  };
}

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
