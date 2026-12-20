import "server-only";

import { createHash } from "node:crypto";

import { posix } from "node:path";

import { isDeepStrictEqual } from "node:util";

import type { Firestore } from "firebase-admin/firestore";

import ts from "typescript";

import { library } from "./componentLibrary";

import { websiteSourcePlan } from "./sourcePlan";

const hash = (x: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(x))
    .digest("hex");

export const shield = Object.freeze({
  version: "website-demo-v1",

  count: 512,

  fileBytes: 200000,

  totalBytes: 8000000
});

export function inspectSources(
  files: ReadonlyMap<string, string>
) {
  const findings = new Set<string>();

  let blocked = "";

  function flag(
    path: string,
    reason: string,
    hard = false
  ) {
    // Preserve the security marker recognised
    // by the existing repair worker.

    if (hard && !blocked) {
      blocked =
        path +
        " — Shield network, environment or integrity review: " +
        reason;
    }

    if (findings.size < 99) {
      findings.add(
        path + " — " + reason
      );
    }
  }

  const report = () =>
    blocked
      ? [blocked, ...findings]
      : [...findings];

  if (
    !files.size ||
    files.size > shield.count
  ) {
    return [
      "source — Shield network, environment or size review"
    ];
  }

  let bytes = 0;

  const names = new Set<string>();

  for (const [path, text] of files) {
    if (
      path.length > 300 ||

      !/^(package\.json|tsconfig\.json|(?:src|tests)\/(?:[\w-]+\/)*[\w.-]+\.(?:tsx?|css))$/.test(
        path
      ) ||

      names.has(path.toLowerCase()) ||

      typeof text !== "string" ||

      text.includes("\0")
    ) {
      flag(
        "source",
        "Invalid or conflicting path or content",
        true
      );

      return report();
    }

    names.add(path.toLowerCase());

    const size = Buffer.byteLength(text);

    bytes += size;

    if (
      size > shield.fileBytes ||

      bytes > shield.totalBytes
    ) {
      flag(
        path,
        "Source size limit",
        true
      );

      return report();
    }
  }

  for (
    const path of [
      "package.json",
      "tsconfig.json"
    ]
  ) {
    const template = library.find(
      item => item.path === path
    );

    try {
      if (
        !template ||

        !isDeepStrictEqual(
          JSON.parse(
            files.get(path) ?? ""
          ),

          JSON.parse(
            template.source
          )
        )
      ) {
        flag(
          path,
          "Configuration differs from approved template",
          true
        );
      }
    } catch {
      flag(
        path,
        "Invalid configuration",
        true
      );
    }
  }

  for (
    const path of [
      "src/app/page.tsx",

      "src/app/layout.tsx",

      "src/components/Assistant.tsx",

      "src/lib/translations.ts",

      "src/app/api/assistant/route.ts",

      "tests/website.test.ts"
    ]
  ) {
    if (!files.has(path)) {
      flag(
        path,
        "Missing required file",
        true
      );
    }
  }

  const graph =
    new Map<string, Set<string>>();

  const clients: string[] = [];

  for (const [path, text] of files) {
    const deny = (why: string) =>
      flag(path, why, true);

    if (
      !text.trim() ||

      /\b(TODO|FIXME)\b|not implemented|^\s*```/im.test(
        text
      )
    ) {
      flag(
        path,
        "Possible unfinished source"
      );
    }

    if (
      /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bsk[-_][\w-]{16,}|(?:password|secret|apiKey)\s*[:=]\s*["'][^"']+["']/i.test(
        text
      )
    ) {
      deny(
        "Possible embedded secret"
      );
    }

    if (
      /https?:\/\/|\b(WebSocket|XMLHttpRequest|sendBeacon|eval|Function)\s*\(|dangerouslySetInnerHTML|process\.env/i.test(
        text
      )
    ) {
      deny(
        "External or executable content"
      );
    }

    if (
      path.endsWith(".css") &&

      /@import\b|url\s*\(/i.test(text)
    ) {
      deny(
        "CSS resource reference"
      );
    }

    if (!/\.tsx?$/.test(path)) {
      continue;
    }

    const links = new Set<string>();

    graph.set(path, links);

    try {
      const result = ts.transpileModule(
        text,

        {
          fileName: path,

          reportDiagnostics: true,

          compilerOptions: {
            jsx: ts.JsxEmit.Preserve,

            target:
              ts.ScriptTarget.ES2022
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
          path,
          "TypeScript syntax error"
        );
      }

      const tree = ts.createSourceFile(
        path,

        text,

        ts.ScriptTarget.Latest,

        true
      );

      for (const stmt of tree.statements) {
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

      function link(spec: string) {
        if (
          spec.startsWith(".") ||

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
              path,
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

          spec.startsWith("next/dist/")
        ) {
          deny(
            "Unapproved import"
          );
        }
      }

      function visit(node: ts.Node) {
        if (
          ts.isImportDeclaration(node) ||

          ts.isExportDeclaration(node)
        ) {
          const spec =
            node.moduleSpecifier;

          if (
            spec &&
            ts.isStringLiteral(spec)
          ) {
            link(spec.text);
          }
        }

        if (
          ts.isImportEqualsDeclaration(node)
        ) {
          deny(
            "Import assignment"
          );
        }

        if (ts.isCallExpression(node)) {
          const fn = node.expression;

          const arg = node.arguments[0];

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

              !arg.text.startsWith("/api/") ||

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

        if (
          ts.isIdentifier(node) &&

          [
            "process",

            "eval",

            "WebSocket",

            "XMLHttpRequest",

            "sendBeacon",

            "EventSource",

            "dangerouslySetInnerHTML"
          ].includes(node.text)
        ) {
          deny(
            "Restricted runtime capability"
          );
        }

        ts.forEachChild(
          node,
          visit
        );
      }

      visit(tree);
    } catch {
      deny(
        "Source inspection failed"
      );
    }

    if (
      path === "src/app/layout.tsx" &&

      !links.has(
        "src/components/Assistant.tsx"
      )
    ) {
      flag(
        path,
        "Assistant missing from layout"
      );
    }

    if (
      path ===
        "src/components/Assistant.tsx" &&

      (
        !/SpeechRecognition|getUserMedia|speechSynthesis/.test(
          text
        ) ||

        !text.includes(
          "/api/assistant"
        )
      )
    ) {
      flag(
        path,
        "Review voice and assistant connection"
      );
    }

    if (
      (
        path ===
          "src/components/Assistant.tsx" ||

        path.endsWith("/page.tsx")
      ) &&

      !links.has(
        "src/lib/translations.ts"
      )
    ) {
      flag(
        path,
        "Missing translation import"
      );
    }

    if (
      path === "src/server/data.ts" &&

      !links.has(
        "src/server/access.ts"
      )
    ) {
      deny(
        "Missing access checks"
      );
    }
  }

  const seen = new Set<string>();

  while (clients.length) {
    const path = clients.pop()!;

    if (seen.has(path)) {
      continue;
    }

    seen.add(path);

    if (
      /^src\/(server|app\/api)\//.test(path)
    ) {
      flag(
        path,
        "Client imports server code",
        true
      );
    }

    for (
      const target of graph.get(path) ?? []
    ) {
      clients.push(target);
    }
  }

  return report();
}

export async function inspectWebsite(
  db: Firestore,

  id: string
) {
  const job = db
    .collection("coreBuildJobs")
    .doc(id);

  const artifacts =
    job.collection("artifacts");

  const manifest =
    artifacts.doc("source-v1");

  const [
    j,
    m,
    t,
    a
  ] = await db.getAll(
    job,

    manifest,

    job.collection("tasks")
      .doc("generate"),

    artifacts.doc("architecture-v1")
  );

  const receipt = t.get("receipt");

  const scope = j.get("scope");

  const design = a.get("design");

  const key = m.get("key");

  if (
    !scope ||

    scope.quoteId !== id ||

    scope.delivery !== "demo" ||

    j.get("engine") !== "website" ||

    design?.engine !== "website" ||

    a.get("owner") !== scope.owner ||

    a.get("project") !== scope.project ||

    a.get("mode") !== scope.mode ||

    a.get("quoteId") !== id ||

    a.get("digest") !== m.get("digest") ||

    j.get(
      "workflow.receipts.design"
    ) !==
      "architecture-v1-" +
      a.get("digest") ||

    t.get("status") !== "completed" ||

    t.get("operation") !==
      id + ":generate" ||

    receipt !== j.get(
      "workflow.receipts.generate"
    ) ||

    !/^[a-f0-9]{64}$/.test(key)
  ) {
    throw Error(
      "Unverified website generation"
    );
  }

  const moduleIds = design.modules.map(
    (
      item: {
        id: string;
      }
    ) => item.id
  );

  const plan = websiteSourcePlan(
    {
      owner: scope.owner,

      project: scope.project,

      mode: scope.mode,

      delivery: "demo",

      approvedIds: moduleIds
    },

    {
      moduleIds,

      pages: design.screens,

      needsReview:
        design.needsReview
    }
  );

  const paths = plan.files.map(
    f => f.path
  );

  const saved = m.get("plan.files");

  if (
    paths.length > shield.count ||

    m.get("total") !== paths.length ||

    m.get("completed") !==
      paths.length ||

    !Array.isArray(saved) ||

    saved.length !== paths.length ||

    saved.some(
      (f, i) =>
        f.path !== paths[i]
    )
  ) {
    throw Error(
      "Manifest mismatch"
    );
  }

  const files =
    new Map<string, string>();

  const hashes: string[] = [];

  let bytes = 0;

  for (const path of paths) {
    const record = await manifest
      .collection("files")
      .doc(hash(path))
      .get();

    const source =
      record.get("source");

    if (
      record.get("path") !== path ||

      record.get("status") !==
        "complete" ||

      record.get("fingerprint") !==
        hash([
          key,
          hashes.length,
          hashes
        ]) ||

      typeof source !== "string" ||

      Buffer.byteLength(source) >
        shield.fileBytes ||

      record.get("digest") !==
        hash(source)
    ) {
      throw Error(
        "Invalid source " + path
      );
    }

    bytes += Buffer.byteLength(source);

    if (bytes > shield.totalBytes) {
      throw Error(
        "Source exceeds inspection limit"
      );
    }

    files.set(
      path,
      source
    );

    hashes.push(
      hash(source)
    );
  }

  if (
    receipt !==
      "source-v1-" +
      hash([key, hashes])
  ) {
    throw Error(
      "Receipt mismatch"
    );
  }

  const findings =
    inspectSources(files);

  const report = {
    receipt,

    findings,

    count: files.size,

    policy: shield.version,

    status: findings.length
      ? "review"
      : "ready-for-isolated-checks"
  };

  await db.runTransaction(
    async tx => {
      const current =
        await tx.get(job);

      if (
        current.get(
          "workflow.receipts.generate"
        ) !== receipt ||

        current.get(
          "workflow.receipts.design"
        ) !== j.get(
          "workflow.receipts.design"
        )
      ) {
        throw Error(
          "Generation changed"
        );
      }

      tx.set(
        artifacts.doc("inspection-v1"),

        {
          ...report,

          checked: Date.now()
        }
      );
    }
  );

  return findings.length
    ? {
        ...report,

        files: null
      }
    : {
        ...report,

        files
      };
}
