import "server-only";

import {
  createHash
} from "node:crypto";

import {
  financeId,
  financeIds
} from "./featurePlan";

import {
  financeRoute
} from "./demoAssistant";

import ts from "typescript";

import type {
  Firestore
} from "firebase-admin/firestore";

import type {
  Handlers
} from "./coreTasks";

import {
  expired
} from "./coreRecovery";

import {
  enabled
} from "./engineQueue";

import {
  modules
} from "./databaseSchema";

import {
  environment,
  normalise,
  safeId
} from "./projectFinance";

import {
  inspectWebsite
} from "./sourceInspection";

const hash = (v: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(v))
    .digest("hex");

const same = (
  a: unknown,
  b: unknown
) =>
  JSON.stringify(a) ===
  JSON.stringify(b);

const stop = (
  reason: string
) => ({
  ok: false,

  retryable: false,

  reason
} as const);

function implementation(
  files: ReadonlyMap<string, string>,

  path: string,

  name: string
) {
  const tree = ts.createSourceFile(
    path,

    files.get(path) ?? "",

    ts.ScriptTarget.Latest,

    true
  );

  return tree.statements.some(
    node =>
      ts.isFunctionDeclaration(node) &&

      node.name?.text === name &&

      node.modifiers?.some(
        m =>
          m.kind ===
          ts.SyntaxKind.ExportKeyword
      ) &&

      node.body?.statements.some(
        ts.isReturnStatement
      )
  );
}

export function financeHandler(
  db: Firestore,

  id: string,

  token: string
): NonNullable<Handlers["finance"]> {
  return async ({
    build,

    operation,

    receipts,

    signal
  }) => {
    const scope = build.scope;

    const f = build.finance;

    if (
      !token ||

      !f ||

      build.engine !== "website" ||

      scope?.delivery !== "demo" ||

      scope.quoteId !== id ||

      operation !== id + ":finance" ||

      !receipts.design ||

      !receipts.generate
    ) {
      return stop(
        "Check finance task scope"
      );
    }

    const {
      owner,
      project,
      mode
    } = scope;

    const book = hash([
      owner,
      project,
      mode
    ]);

    if (
      !safeId(owner) ||

      !safeId(project) ||

      !["test", "live"].includes(mode) ||

      f.book !== book ||

      f.owner !== owner ||

      f.project !== project ||

      f.mode !== mode ||

      !Number.isSafeInteger(
        f.version
      ) ||

      f.version < 1 ||

      f.currency !== "ZAR" ||

      f.assistant !== true ||

      f.voice !== true
    ) {
      return stop(
        "Check finance book binding"
      );
    }

    const selected =
      normalise(f.selected);

    if (
      !selected.length ||

      !same(selected, f.selected)
    ) {
      return stop(
        "Check approved modules"
      );
    }

    const ids: string[] =
      selected.map(financeId);

    const job = db
      .collection("coreBuildJobs")
      .doc(id);

    signal.throwIfAborted();

    const lease = (
      await job.get()
    ).get("active.lease");

    if (!lease) {
      return stop(
        "Missing finance lease"
      );
    }

    const checked =
      await inspectWebsite(db, id);

    signal.throwIfAborted();

    const files = checked.files;

    if (
      !files ||

      checked.receipt !==
        receipts.generate ||

      !implementation(
        files,

        "src/server/access.ts",

        "authorizeFinance"
      ) ||

      !files.get(
        "src/server/data.ts"
      )
    ) {
      return stop(
        "Review finance source inspection"
      );
    }

    for (const key of financeIds) {
      if (ids.includes(key)) {
        if (
          !implementation(
            files,

            "src/server/features/" +
              key +
              ".ts",

            "preview"
          ) ||

          files.get(
            "src/app/api/features/" +
            key +
            "/route.ts"
          ) !== financeRoute(key)
        ) {
          return stop(
            "Review private demo implementation for " +
            key
          );
        }
      } else if (
        files.has(
          "src/server/features/" +
          key +
          ".ts"
        ) ||

        files.has(
          "src/app/api/features/" +
          key +
          "/route.ts"
        )
      ) {
        return stop(
          "Unapproved financial module " +
          key
        );
      }
    }

    // Inspect public-facing files for
    // direct private finance references.

    for (const [path, source] of files) {
      if (
        !/^(src\/components\/|src\/app\/(?!api\/))/.test(
          path
        )
      ) {
        continue;
      }

      if (
        ids.some(
          key =>
            source.includes(
              "/api/features/" + key
            ) ||

            source.includes(
              "/server/features/" + key
            )
        )
      ) {
        return stop(
          "Review public finance reference"
        );
      }
    }

    return db.runTransaction(
      async tx => {
        const [
          j,

          plan,

          account,

          purchase,

          agreement,

          design,

          flags,

          platform
        ] = await tx.getAll(
          job,

          db.collection("customers")
            .doc(owner)
            .collection("financePlans")
            .doc(project),

          db.collection(
            "customerFinanceBooks"
          ).doc(book),

          db.collection(
            "appBuilderPurchases"
          ).doc(project),

          db.collection(
            "coreAgreements"
          ).doc(id),

          job.collection(
            "artifacts"
          ).doc("architecture-v1"),

          db.doc(
            "settings/coreEngines"
          ),

          db.doc(
            "settings/platform"
          )
        );

        signal.throwIfAborted();

        if (
          j.get("status") !==
            "running" ||

          j.get("token") !== token ||

          j.get("engine") !==
            "website" ||

          j.get("active.stage") !==
            "finance" ||

          j.get("active.lease") !==
            lease ||

          expired(
            j.get("updated"),

            j.get("active.deadline")
          ) ||

          j.get(
            "workflow.receipts.design"
          ) !== receipts.design ||

          j.get(
            "workflow.receipts.generate"
          ) !== receipts.generate ||

          !enabled(
            flags.data() ?? {},
            "website"
          ) ||

          platform.get(
            "maintenance"
          ) === true ||

          platform.get(
            "demosPaused"
          ) === true
        ) {
          return stop(
            "Finance task paused or changed"
          );
        }

        for (const field of [
          "owner",

          "project",

          "mode",

          "book",

          "version",

          "currency",

          "assistant",

          "voice",

          "selected"
        ]) {
          if (
            !same(
              j.get(
                "finance." + field
              ),

              f[field]
            )
          ) {
            return stop(
              "Finance job changed"
            );
          }
        }

        if (
          j.get("scope.owner") !==
            owner ||

          j.get("scope.project") !==
            project ||

          j.get("scope.mode") !==
            mode ||

          j.get("scope.quoteId") !==
            id ||

          j.get("scope.delivery") !==
            "demo" ||

          plan.get("by") !== owner ||

          plan.get("mode") !== mode ||

          plan.get("version") !==
            f.version ||

          !same(
            plan.get("selected"),
            selected
          ) ||

          account.get("owner") !==
            owner ||

          account.get("project") !==
            project ||

          account.get("mode") !== mode ||

          purchase.get(
            "ownerUid"
          ) !== owner ||

          purchase.get(
            "quoteId"
          ) !== id ||

          environment(
            purchase.get("mode"),

            purchase.get("status")
          ) !== mode ||

          agreement.get(
            "owner"
          ) !== owner ||

          agreement.get(
            "receipt.project"
          ) !== project ||

          agreement.get(
            "terms.id"
          ) !== id ||

          agreement.get(
            "terms.mode"
          ) !== mode ||

          !same(
            agreement.get(
              "terms.finance"
            ),

            selected
          ) ||

          !same(
            agreement.get(
              "receipt.finance"
            ),

            selected
          ) ||

          agreement.get(
            "terms.engine"
          ) !== "website" ||

          agreement.get(
            "paymentStatus"
          ) !== (
            mode === "test"

              ? "test_only"

              : "verified"
          )
        ) {
          return stop(
            "Review finance approval and ownership"
          );
        }

        const d =
          design.get("design");

        if (
          design.get("owner") !==
            owner ||

          design.get("project") !==
            project ||

          design.get("mode") !==
            mode ||

          design.get("quoteId") !==
            id ||

          receipts.design !==
            "architecture-v1-" +
            design.get("digest") ||

          d?.needsReview !== false ||

          d.engine !== "website" ||

          !same(
            d.finance,
            selected
          ) ||

          d.permissions?.default !==
            "deny" ||

          d.permissions.tenant !==
            "project" ||

          !same(
            d.permissions.finance,

            [
              "read-authorised-finance"
            ]
          ) ||

          !same(
            d.permissions.visitor,

            [
              "read-public-content"
            ]
          ) ||

          !same(
            d.assistant?.allowedActions,

            [
              "explain",
              "draft"
            ]
          ) ||

          !Array.isArray(d.screens) ||

          !d.screens.length ||

          d.screens.some(
            (s: {
              role: string;
            }) =>
              s.role !== "visitor"
          ) ||

          !Array.isArray(
            d.requirements?.privateFinance
          ) ||

          d.requirements.privateFinance
            .length !== ids.length ||

          !Array.isArray(d.modules)
        ) {
          return stop(
            "Review financial design permissions"
          );
        }

        for (const key of financeIds) {
          const found =
            d.modules.filter(
              (m: {
                id: string;
              }) => m.id === key
            );

          const rules =
            d.requirements.privateFinance
              .filter(
                (p: {
                  id: string;
                }) => p.id === key
              );

          const rule = rules[0];

          if (
            rules.length !==
              Number(ids.includes(key)) ||

            (
              rule &&

              (
                rule.method !== "GET" ||

                rule.data !==
                  "synthetic-only" ||

                rule.role !== (
                  key === "payroll"

                    ? "payroll"

                    : "finance"
                ) ||

                rule.path !==
                  "/api/features/" +
                  key ||

                !same(
                  rule.records,

                  modules[key].records
                )
              )
            )
          ) {
            return stop(
              "Review financial workflow for " +
              key
            );
          }

          if (
            found.length !==
              Number(ids.includes(key)) ||

            (
              found.length &&

              !same(
                found[0].records,

                modules[key].records
              )
            )
          ) {
            return stop(
              "Review financial records for " +
              key
            );
          }
        }

        return {
          ok: true as const,

          receipt:
            "finance-v2-" +

            hash([
              id,

              book,

              f.version,

              selected,

              receipts.design,

              receipts.generate
            ])
        };
      }
    );
  };
}
