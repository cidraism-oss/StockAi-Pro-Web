import ts from "typescript";

const allowed = new Set([
  "ReactNode",

  "ReactElement",

  "CSSProperties",

  "PropsWithChildren",

  "ComponentProps",

  "ComponentPropsWithoutRef",

  "ComponentPropsWithRef",

  "ElementType",

  "ComponentType",

  "RefObject",

  "ReactPortal",

  "HTMLAttributes",

  "ButtonHTMLAttributes",

  "InputHTMLAttributes",

  "AnchorHTMLAttributes",

  "ChangeEventHandler",

  "MouseEventHandler",

  "KeyboardEventHandler",

  "FocusEventHandler"
]);

export function diagnostics(errors) {
  if (
    !Array.isArray(errors) ||

    !errors.length ||

    errors.length > 50
  ) {
    return [];
  }

  const clean = [];

  for (const e of errors) {
    if (
      typeof e?.path !== "string" ||

      !e.path ||

      e.path.length > 300 ||

      typeof e.code !== "string" ||

      !/^TS\d{3,6}$/.test(e.code) ||

      !Number.isSafeInteger(e.line) ||

      e.line < 1
    ) {
      return [];
    }

    clean.push({
      path: e.path,

      code: e.code,

      line: e.line
    });
  }

  return clean;
}

export function repairTypes(
  source,

  issues
) {
  const tree = ts.createSourceFile(
    "page.tsx",

    source,

    ts.ScriptTarget.Latest,

    true
  );

  const imported =
    new Set();

  const refs =
    new Map();

  function visit(node) {
    if (
      ts.isImportDeclaration(node)
    ) {
      const clause =
        node.importClause;

      if (clause?.name) {
        imported.add(
          clause.name.text
        );
      }

      const bindings =
        clause?.namedBindings;

      if (
        bindings &&

        ts.isNamespaceImport(bindings)
      ) {
        imported.add(
          bindings.name.text
        );

      } else if (bindings) {
        for (
          const item of bindings.elements
        ) {
          imported.add(
            item.name.text
          );
        }
      }
    }

    if (
      ts.isTypeReferenceNode(node)
    ) {
      const name =
        node.typeName;

      const line =
        tree.getLineAndCharacterOfPosition(
          name.getStart(tree)
        ).line + 1;

      const list =
        refs.get(line) ?? [];

      if (
        ts.isIdentifier(name)

          ? allowed.has(name.text)

          : allowed.has(name.right.text)
      ) {
        list.push(name);
      }

      refs.set(
        line,

        list
      );
    }

    ts.forEachChild(
      node,

      visit
    );
  }

  visit(tree);

  const types =
    new Set();

  for (const issue of issues) {
    const list =
      refs.get(issue.line);

    if (
      list?.length !== 1
    ) {
      return null;
    }

    const name =
      list[0];

    if (
      issue.code === "TS2503" &&

      ts.isQualifiedName(name) &&

      ts.isIdentifier(name.left) &&

      name.left.text === "React" &&

      allowed.has(name.right.text)
    ) {
      types.add("React");

    } else if (
      [
        "TS2304",

        "TS2552"
      ].includes(issue.code) &&

      ts.isIdentifier(name) &&

      allowed.has(name.text)
    ) {
      types.add(
        name.text
      );

    } else {
      return null;
    }
  }

  if (
    !types.size ||

    [...types].some(
      t => imported.has(t)
    )
  ) {
    return null;
  }

  return [...types].sort();
}

export function emitted(source) {
  const output =
    ts.transpileModule(
      source,

      {
        fileName:
          "page.tsx",

        reportDiagnostics:
          true,

        compilerOptions: {
          jsx:
            ts.JsxEmit.ReactJSX,

          module:
            ts.ModuleKind.ESNext,

          target:
            ts.ScriptTarget.ES2022
        }
      }
    );

  if (
    output.diagnostics?.some(
      d =>
        d.category ===
        ts.DiagnosticCategory.Error
    )
  ) {
    return null;
  }

  return output.outputText;
}
