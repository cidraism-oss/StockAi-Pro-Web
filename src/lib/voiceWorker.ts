import "server-only";

import ts from "typescript";

import {
  createHash
} from "node:crypto";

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
  inspectWebsite
} from "./sourceInspection";

import {
  widget,
  widgetPath
} from "./voiceWidget";

export function mounted(
  source: string
) {
  const file = ts.createSourceFile(
    "layout.tsx",

    source,

    ts.ScriptTarget.Latest,

    true
  );

  const names = new Set<string>();

  for (const node of file.statements) {
    if (
      !ts.isImportDeclaration(node) ||

      !ts.isStringLiteral(
        node.moduleSpecifier
      ) ||

      !/^(?:@|\.\.)\/components\/Assistant$/.test(
        node.moduleSpecifier.text
      )
    ) {
      continue;
    }

    const clause =
      node.importClause;

    if (clause?.name) {
      names.add(
        clause.name.text
      );
    }

    const named =
      clause?.namedBindings;

    if (
      named &&
      ts.isNamedImports(named)
    ) {
      for (const n of named.elements) {
        if (
          (
            n.propertyName ??
            n.name
          ).text === "Assistant"
        ) {
          names.add(n.name.text);
        }
      }
    }
  }

  for (const node of file.statements) {
    if (
      !ts.isFunctionDeclaration(node) ||

      !node.body ||

      !node.modifiers?.some(
        m =>
          m.kind ===
          ts.SyntaxKind.DefaultKeyword
      )
    ) {
      continue;
    }

    const returns =
      node.body.statements.filter(
        ts.isReturnStatement
      );

    if (returns.length !== 1) {
      return false;
    }

    let root = returns[0].expression;

    while (
      root &&
      ts.isParenthesizedExpression(root)
    ) {
      root = root.expression;
    }

    if (
      !root ||

      !ts.isJsxElement(root) ||

      root.openingElement.tagName
        .getText() !== "html"
    ) {
      return false;
    }

    return root.children.some(
      body =>
        ts.isJsxElement(body) &&

        body.openingElement.tagName
          .getText() === "body" &&

        body.children.some(
          child =>
            ts.isJsxSelfClosingElement(
              child
            ) &&

            names.has(
              child.tagName.getText()
            )
        )
    );
  }

  return false;
}

export function voiceHandler(
  db: Firestore,

  id: string,

  token: string
): NonNullable<Handlers["voice"]> {
  return async ({
    build,

    operation,

    receipts,

    signal
  }) => {
    const stop = (
      reason: string
    ) => ({
      ok: false,

      reason,

      retryable: false
    } as const);

    const scope = build.scope;

    if (
      !token ||

      build.engine !== "website" ||

      scope?.delivery !== "demo" ||

      scope.quoteId !== id ||

      scope.voice !== true ||

      scope.assistant !== true ||

      operation !== id + ":voice" ||

      !receipts.generate ||

      !receipts.assistant
    ) {
      return stop(
        "Review voice scope"
      );
    }

    signal.throwIfAborted();

    const checked =
      await inspectWebsite(
        db,
        id
      );

    if (
      !checked.files ||

      checked.receipt !==
        receipts.generate ||

      checked.files.get(
        widgetPath
      ) !== widget ||

      !checked.files.has(
        "src/lib/translations.ts"
      )
    ) {
      return stop(
        "Review voice sources"
      );
    }

    if (
      !mounted(
        checked.files.get(
          "src/app/layout.tsx"
        ) ?? ""
      )
    ) {
      return stop(
        "Place <Assistant /> directly inside the default layout body"
      );
    }

    const job = await db
      .collection("coreBuildJobs")
      .doc(id)
      .get();

    signal.throwIfAborted();

    if (
      job.get("status") !== "running" ||

      job.get("token") !== token ||

      job.get("active.stage") !==
        "voice" ||

      !job.get("active.lease") ||

      expired(
        job.get("updated"),

        job.get("active.deadline")
      ) ||

      job.get(
        "workflow.receipts.assistant"
      ) !== receipts.assistant ||

      job.get(
        "workflow.receipts.generate"
      ) !== receipts.generate
    ) {
      return stop(
        "Voice task changed"
      );
    }

    const digest = createHash("sha256")
      .update(
        JSON.stringify([
          id,

          receipts.generate,

          receipts.assistant,

          widget
        ])
      )
      .digest("hex");

    return {
      ok: true,

      receipt:
        "voice-v1-" + digest
    };
  };
}
