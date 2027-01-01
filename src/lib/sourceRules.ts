import "server-only";

import {
  posix
} from "node:path";

import ts from "typescript";

const restricted = new Set([
  "process",
  "eval",
  "Function",
  "WebSocket",
  "XMLHttpRequest",
  "sendBeacon",
  "EventSource",
  "dangerouslySetInnerHTML",
  "innerHTML",
  "outerHTML",
  "insertAdjacentHTML",
  "Worker",
  "SharedWorker",
  "importScripts",
  "WebTransport",
  "RTCPeerConnection"
]);

export function reviewCode(
  path: string,
  text: string,
  files: ReadonlyMap<string, string>,
  clients: string[],
  flag: (
    reason: string,
    hard?: boolean
  ) => void
) {
  const links = new Set<string>();

  const deny = (why: string) =>
    flag(why, true);

  function link(spec: string) {
    if (
      spec.startsWith("./") ||
      spec.startsWith("../") ||
      spec.startsWith("@/")
    ) {
      const base = spec.startsWith("@/")
        ? posix.normalize(
            "src/" + spec.slice(2)
          )
        : posix.join(
            posix.dirname(path),
            spec
          );

      const target = [
        "",
        ".ts",
        ".tsx",
        "/index.ts",
        "/index.tsx"
      ]
        .map(ext => base + ext)
        .find(p => files.has(p));

      if (!target) {
        return flag(
          "Unresolved local import"
        );
      }

      if (
        path.startsWith("src/") &&
        target.startsWith("tests/")
      ) {
        deny(
          "Test import in app"
        );
      }

      links.add(target);

      return;
    }

    if (
      path.startsWith("tests/") &&
      /^node:(test|assert)(\/strict)?$/.test(
        spec
      )
    ) {
      return;
    }

    if (
      !/^(react|react-dom|next)(\/[\w-]+)*$/.test(
        spec
      ) ||
      /^next\/dist(\/|$)/.test(spec)
    ) {
      deny(
        "Unapproved import"
      );
    }
  }

  function visit(n: ts.Node) {
    if (
      ts.isImportDeclaration(n) ||
      ts.isExportDeclaration(n)
    ) {
      const s = n.moduleSpecifier;

      if (
        s &&
        ts.isStringLiteral(s)
      ) {
        link(s.text);
      }
    }

    if (
      ts.isImportEqualsDeclaration(n)
    ) {
      deny(
        "Import assignment"
      );
    }

    if (ts.isIdentifier(n)) {
      if (restricted.has(n.text)) {
        deny(
          "Restricted runtime capability"
        );
      }

      if (
        [
          "fetch",
          "require"
        ].includes(n.text) &&
        !(
          ts.isCallExpression(n.parent) &&
          n.parent.expression === n
        )
      ) {
        deny(
          "Indirect runtime call"
        );
      }
    }

    if (
      ts.isElementAccessExpression(n) &&
      ts.isStringLiteralLike(
        n.argumentExpression
      )
    ) {
      const key =
        n.argumentExpression.text;

      if (
        restricted.has(key) ||
        key === "fetch" ||
        key === "require"
      ) {
        deny(
          "Restricted property"
        );
      }
    }

    if (
      ts.isJsxOpeningElement(n) ||
      ts.isJsxSelfClosingElement(n)
    ) {
      if (
        /^(script|iframe|object|embed|base)$/i.test(
          n.tagName.getText()
        )
      ) {
        deny(
          "Active markup"
        );
      }
    }

    if (ts.isCallExpression(n)) {
      const fn = n.expression;

      const arg = n.arguments[0];

      if (
        fn.kind ===
          ts.SyntaxKind.ImportKeyword ||
        (
          ts.isIdentifier(fn) &&
          fn.text === "require"
        )
      ) {
        if (
          arg &&
          ts.isStringLiteral(arg)
        ) {
          link(arg.text);
        } else {
          deny(
            "Computed import"
          );
        }
      }

      if (
        ts.isIdentifier(fn) &&
        fn.text === "fetch" &&
        (
          !arg ||
          !ts.isStringLiteral(arg) ||
          !/^\/api\/[\w-]+(?:\/[\w-]+)*$/.test(
            arg.text
          ) ||
          !files.has(
            "src/app" +
              arg.text +
              "/route.ts"
          )
        )
      ) {
        deny(
          "Unverified request"
        );
      }
    }

    ts.forEachChild(n, visit);
  }

  try {
    const result = ts.transpileModule(
      text,
      {
        fileName: path,

        reportDiagnostics: true,

        compilerOptions: {
          jsx: ts.JsxEmit.Preserve,
          target: ts.ScriptTarget.ES2022
        }
      }
    );

    if (
      result.diagnostics?.some(
        d =>
          d.category ===
          ts.DiagnosticCategory.Error
      )
    ) {
      flag(
        "TypeScript syntax error"
      );
    }

    const tree = ts.createSourceFile(
      path,
      text,
      ts.ScriptTarget.Latest,
      true
    );

    for (
      const stmt of tree.statements
    ) {
      if (
        !ts.isExpressionStatement(stmt) ||
        !ts.isStringLiteral(
          stmt.expression
        )
      ) {
        break;
      }

      if (
        stmt.expression.text ===
        "use client"
      ) {
        clients.push(path);
      }
    }

    visit(tree);
  } catch {
    deny(
      "Source inspection failed"
    );
  }

  return links;
}
