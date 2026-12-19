import "server-only";

import {
  createHash
} from "node:crypto";

import {
  posix
} from "node:path";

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
  features,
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

// Check generated financial service wiring.
// Runtime permission tests belong in isolation.

function wired(
  files: ReadonlyMap<string, string>,
  id: string
) {
  const service =
    "src/server/features/" + id;

  const route =
    "src/app/api/features/" +
    id +
    "/route.ts";

  if (
    !files.get(service + ".ts")?.trim() ||
    !files.get(route)
  ) {
    return false;
  }

  const tree = ts.createSourceFile(
    route,

    files.get(route)!,

    ts.ScriptTarget.Latest,

    true
  );

  const imports =
    new Map<string, string>();

  for (const node of tree.statements) {
    if (
      !ts.isImportDeclaration(node) ||

      !ts.isStringLiteral(
        node.moduleSpecifier
      )
    ) {
      continue;
    }

    const clause =
      node.importClause;

    if (
      !clause ||
      clause.isTypeOnly
    ) {
      continue;
    }

    const spec =
      node.moduleSpecifier.text;

    if (
      !spec.startsWith("@/") &&
      !spec.startsWith(".")
    ) {
      continue;
    }

    const path = (
      spec.startsWith("@/")

        ? "src/" + spec.slice(2)

        : posix.join(
            posix.dirname(route),
            spec
          )
    ).replace(/\.ts$/, "");

    if (clause.name) {
      imports.set(
        clause.name.text,
        path
      );
    }

    const names =
      clause.namedBindings;

    if (
      names &&
      ts.isNamespaceImport(names)
    ) {
      imports.set(
        names.name.text,
        path
      );
    }

    if (
      names &&
      ts.isNamedImports(names)
    ) {
      for (const n of names.elements) {
        if (!n.isTypeOnly) {
          imports.set(
            n.name.text,
            path
          );
        }
      }
    }
  }

  let handlers = 0;

  for (const node of tree.statements) {
    if (ts.isExportDeclaration(node)) {
      return false;
    }

    if (
      !ts.canHaveModifiers(node) ||

      !ts.getModifiers(node)?.some(
        m =>
          m.kind ===
          ts.SyntaxKind.ExportKeyword
      )
    ) {
      continue;
    }

    if (ts.isVariableStatement(node)) {
      return false;
    }

    if (
      !ts.isFunctionDeclaration(node) ||

      !node.body ||

      !/^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)$/.test(
        node.name?.text ?? ""
      )
    ) {
      continue;
    }

    handlers++;

    let access = false;

    let used = false;

    function visit(n: ts.Node) {
      if (ts.isFunctionLike(n)) {
        return;
      }

      ts.forEachChild(
        n,
        visit
      );

      if (!ts.isCallExpression(n)) {
        return;
      }

      const callee =
        n.expression;

      const base =
        ts.isPropertyAccessExpression(
          callee
        )

          ? callee.expression

          : callee;

      if (!ts.isIdentifier(base)) {
        return;
      }

      const path =
        imports.get(base.text);

      if (
        path === "src/server/access"
      ) {
        access = true;
      }

      if (path === service) {
        used = access;
      }
    }

    visit(node.body);

    if (!used) {
      return false;
    }
  }

  return handlers > 0;
}

// Financial verification stage for
// authorised website demonstration builds.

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

    const selected = normalise(
      f.selected
    );

    if (
      !selected.length ||

      !same(
        selected,
        f.selected
      )
    ) {
      return stop(
        "Check approved modules"
      );
    }

    // Additional financial modules require
    // dedicated website verification rules.

    const extra = selected.filter(
      k =>
        ![
          "ledger",
          "payroll",
          "inventory"
        ].includes(k)
    );

    if (extra.length) {
      return stop(
        "Missing dedicated website checks for " +

        extra.map(
          k => features[k]
        ).join(", ")
      );
    }

    // Translate financial plan identifiers
    // into generated website module names.

    const ids: string[] = selected.map(
      k =>
        k === "inventory"

          ? "stock"

          : k
    );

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
      await inspectWebsite(
        db,
        id
      );

    signal.throwIfAborted();

    const files = checked.files;

    if (
      !files ||

      checked.receipt !==
        receipts.generate ||

      !files.get(
        "src/server/access.ts"
      ) ||

      !files.get(
        "src/server/data.ts"
      )
    ) {
      return stop(
        "Review finance source inspection"
      );
    }

    // Each approved financial module must
    // have matching server implementation
    // and authorised API wiring.

    for (const key of [
      "ledger",
      "payroll",
      "stock"
    ]) {
      if (ids.includes(key)) {
        if (!wired(files, key)) {
          return stop(
            "Review access and service calls for " +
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

    // Revalidate approvals and ownership
    // against the latest database records.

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

          account.get("mode") !==
            mode ||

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

        // Verify the approved architecture
        // and financial assistant permissions.

        const d = design.get(
          "design"
        );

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

          !Array.isArray(d.modules)
        ) {
          return stop(
            "Review financial design permissions"
          );
        }

        for (const key of [
          "ledger",

          "payroll",

          "stock"
        ]) {
          const found = d.modules.filter(
            (m: {
              id: string;
            }) => m.id === key
          );

          if (
            found.length !==
              Number(
                ids.includes(key)
              ) ||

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

        // Issue a deterministic verification
        // receipt bound to the approved build.

        return {
          ok: true as const,

          receipt:
            "finance-v1-" +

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
