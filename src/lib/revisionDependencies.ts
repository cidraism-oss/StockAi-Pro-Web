import ts from "typescript";

import {
  hash
} from "./previewAccess.mjs";

export type RevisionTarget = {
  page: number;

  path: string;

  digest: string;
};

export const revisionDigest = (
  source: string
) => hash(
  JSON.stringify(source)
);

export function verifyRevisionTarget(
  t: RevisionTarget,

  source: string
) {
  const path =
    t.page === 1
      ? "src/app/page.tsx"
      : `src/app/page-${t.page}/page.tsx`;

  if (
    !Number.isInteger(t.page) ||

    t.page < 1 ||

    t.page > 100 ||

    t.path !== path ||

    !source ||

    revisionDigest(source) !== t.digest
  ) {
    throw Error(
      "Target mismatch"
    );
  }
}

export function revisionStructure(
  source: string
) {
  const tree = ts.createSourceFile(
    "page.tsx",

    source,

    ts.ScriptTarget.Latest,

    true
  );

  const diagnostics = ts.transpileModule(
    source,

    {
      fileName: "page.tsx",

      reportDiagnostics: true,

      compilerOptions: {
        jsx: ts.JsxEmit.Preserve,

        target: ts.ScriptTarget.ES2020
      }
    }
  ).diagnostics;

  if (
    diagnostics?.some(
      d =>
        d.category ===
        ts.DiagnosticCategory.Error
    )
  ) {
    throw Error(
      "Invalid TSX"
    );
  }

  const pages = tree.statements
    .filter(
      ts.isFunctionDeclaration
    )
    .filter(
      f =>
        f.name?.text === "Page" &&

        f.modifiers?.some(
          m =>
            m.kind ===
            ts.SyntaxKind.DefaultKeyword
        )
    );

  const returns =
    pages[0]?.body?.statements.filter(
      ts.isReturnStatement
    );

  let root =
    returns?.[0]?.expression;

  while (
    root &&

    ts.isParenthesizedExpression(root)
  ) {
    root = root.expression;
  }

  if (
    pages.length !== 1 ||

    returns?.length !== 1 ||

    !root ||

    !ts.isJsxElement(root) ||

    root.openingElement.getText() !==
      "<main>" ||

    source.split("<main>").length !== 2 ||

    source.split("</main>").length !== 2
  ) {
    throw Error(
      "Review page structure"
    );
  }

  const imports = tree.statements
    .filter(
      ts.isImportDeclaration
    )
    .map(
      i => i.getText()
    );

  return {
    root,

    imports
  };
}
