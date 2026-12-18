import "server-only";

import {
  createHash
} from "node:crypto";

import {
  posix
} from "node:path";

import type {
  Firestore
} from "firebase-admin/firestore";

import ts from "typescript";

import {
  websiteSourcePlan
} from "./sourcePlan";

const hash = (x: unknown) =>
  createHash("sha256")
    .update(JSON.stringify(x))
    .digest("hex");

type Plan = ReturnType<
  typeof websiteSourcePlan
>;

export function inspectSources(
  files: ReadonlyMap<string, string>
) {
  const findings =
    new Set<string>();

  const flag = (
    path: string,
    reason: string
  ) => {
    if (findings.size < 100) {
      findings.add(
        path + " — " + reason
      );
    }
  };

  function json(path: string) {
    try {
      const value = JSON.parse(
        files.get(path) ?? ""
      );

      if (
        value &&
        typeof value === "object" &&
        !Array.isArray(value)
      ) {
        return value;
      }
    } catch {}

    flag(
      path,
      "Invalid JSON object"
    );

    return {};
  }

  const pkg = json(
    "package.json"
  );

  const cfg = json(
    "tsconfig.json"
  );

  const deps = {
    ...pkg.dependencies,

    ...pkg.devDependencies
  };

  const allowed = new Set([
    "next",
    "react",
    "react-dom",
    "typescript",
    "@types/node",
    "@types/react",
    "@types/react-dom"
  ]);

  for (const name of [
    "next",
    "react",
    "react-dom",
    "typescript"
  ]) {
    if (
      !Object.hasOwn(deps, name)
    ) {
      flag(
        "package.json",
        "Missing " + name
      );
    }
  }

  for (const list of [
    pkg.dependencies,
    pkg.devDependencies
  ]) {
    for (
      const [name, version]
      of Object.entries(list ?? {})
    ) {
      if (
        !allowed.has(name) ||
        typeof version !== "string" ||
        !/^[~^]?\d+\.\d+\.\d+$/.test(
          version
        )
      ) {
        flag(
          "package.json",
          "Review dependency or version"
        );
      }
    }
  }

  const scripts:
    Record<string, string> = {
      build: "next build",

      dev: "next dev",

      start: "next start",

      typecheck: "tsc --noEmit",

      test: "node --test"
    };

  if (
    pkg.scripts?.build !==
      scripts.build ||
    pkg.overrides ||
    pkg.workspaces ||
    Object.keys(pkg).some(
      k =>
        /^(optionalDependencies|peerDependencies|resolutions|bin)$/.test(
          k
        )
    ) ||
    Object.entries(
      pkg.scripts ?? {}
    ).some(
      ([k, v]) =>
        !Object.hasOwn(scripts, k) ||
        scripts[k] !== v
    )
  ) {
    flag(
      "package.json",
      "Review scripts or package configuration"
    );
  }

  if (
    cfg.extends ||
    cfg.references ||
    cfg.compilerOptions?.strict !== true
  ) {
    flag(
      "tsconfig.json",
      "Check strict mode or external configuration"
    );
  }

  for (
    const [path, text] of files
  ) {
    const warn = (
      reason: string
    ) => flag(path, reason);

    if (
      !text.trim() ||
      /\b(TODO|FIXME)\b|not implemented|^\s*```/im.test(
        text
      )
    ) {
      warn(
        "Possible unfinished source"
      );
    }

    if (
      /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bsk[-_][\w-]{16,}|(?:password|secret|apiKey)\s*[:=]\s*["'][^"']+["']/i.test(
        text
      )
    ) {
      warn(
        "Possible embedded secret"
      );
    }

    if (
      /https?:\/\/|\b(WebSocket|XMLHttpRequest|sendBeacon|eval|Function)\s*\(|dangerouslySetInnerHTML|process\.env/i.test(
        text
      )
    ) {
      warn(
        "Review network, environment or executable content"
      );
    }

    if (
      !/\.tsx?$/.test(path)
    ) {
      continue;
    }

    const result =
      ts.transpileModule(
        text,
        {
          fileName: path,

          reportDiagnostics: true,

          compilerOptions: {
            jsx:
              ts.JsxEmit.Preserve,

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
      warn(
        "TypeScript syntax error"
      );
    }

    const tree =
      ts.createSourceFile(
        path,

        text,

        ts.ScriptTarget.Latest,

        true
      );

    const client =
      /^\s*["']use client["']/.test(
        text
      );

    const links =
      new Set<string>();

    function checkImport(
      spec: string
    ) {
      if (
        spec.startsWith(".") ||
        spec.startsWith("@/")
      ) {
        const base =
          spec.startsWith("@/")
            ? posix.normalize(
                "src/" +
                spec.slice(2)
              )
            : posix.join(
                posix.dirname(path),
                spec
              );

        const match = [
          "",
          ".ts",
          ".tsx",
          "/index.ts",
          "/index.tsx"
        ]
          .map(
            ext => base + ext
          )
          .find(
            p => files.has(p)
          );

        if (!match) {
          return warn(
            "Unresolved local import"
          );
        }

        if (
          client &&
          /^src\/(server|app\/api)\//.test(
            match
          )
        ) {
          warn(
            "Client imports server code"
          );
        }

        links.add(match);
      } else {
        const name =
          spec.split("/")[0];

        if (
          path.startsWith("tests/") &&
          /^node:(test|assert)(\/strict)?$/.test(
            spec
          )
        ) {
          return;
        }

        if (
          ![
            "next",
            "react",
            "react-dom"
          ].includes(name) ||
          !Object.hasOwn(
            deps,
            name
          )
        ) {
          warn(
            "Unapproved or undeclared import"
          );
        }
      }
    }

    function visit(
      node: ts.Node
    ) {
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
          checkImport(
            spec.text
          );
        }
      }

      if (
        ts.isCallExpression(node)
      ) {
        const call =
          node.expression.getText(
            tree
          );

        const arg =
          node.arguments[0];

        if (
          call === "require" ||
          call === "import"
        ) {
          if (
            arg &&
            ts.isStringLiteral(arg)
          ) {
            checkImport(
              arg.text
            );
          } else {
            warn(
              "Computed import"
            );
          }
        }

        if (
          call === "fetch" &&
          (
            !arg ||
            !ts.isStringLiteral(arg) ||
            !arg.text.startsWith(
              "/api/"
            ) ||
            !files.has(
              "src/app" +
              arg.text +
              "/route.ts"
            )
          )
        ) {
          warn(
            "Unverified request"
          );
        }
      }

      ts.forEachChild(
        node,
        visit
      );
    }

    visit(tree);

    if (
      path ===
        "src/app/layout.tsx" &&
      !links.has(
        "src/components/Assistant.tsx"
      )
    ) {
      warn(
        "Assistant missing from layout"
      );
    }

    if (
      path ===
        "src/components/Assistant.tsx"
    ) {
      if (
        !/SpeechRecognition|getUserMedia|speechSynthesis/.test(
          text
        ) ||
        !text.includes(
          "/api/assistant"
        )
      ) {
        warn(
          "Review voice and assistant connection"
        );
      }

      if (
        !links.has(
          "src/lib/translations.ts"
        )
      ) {
        warn(
          "Missing translation import"
        );
      }
    }

    if (
      path.endsWith("/page.tsx") &&
      !links.has(
        "src/lib/translations.ts"
      )
    ) {
      warn(
        "Review page translation coverage"
      );
    }

    if (
      path === "src/server/data.ts" &&
      !links.has(
        "src/server/access.ts"
      )
    ) {
      warn(
        "Review project access checks"
      );
    }
  }

  return [
    ...findings
  ];
}

// Trusted worker only.
// Compile only the exact returned snapshot.

export async function inspectWebsite(
  db: Firestore,
  id: string
) {
  const job = db.collection(
    "coreBuildJobs"
  ).doc(id);

  const artifacts = job.collection(
    "artifacts"
  );

  const manifest = artifacts.doc(
    "source-v1"
  );

  const task = job.collection(
    "tasks"
  ).doc("generate");

  const [
    j,
    m,
    t,
    a
  ] = await db.getAll(
    job,

    manifest,

    task,

    artifacts.doc(
      "architecture-v1"
    )
  );

  const receipt =
    t.get("receipt");

  const scope =
    j.get("scope");

  const design =
    a.get("design");

  const key =
    m.get("key");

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
    a.get("digest") !==
      m.get("digest") ||
    j.get(
      "workflow.receipts.design"
    ) !==
      "architecture-v1-" +
      a.get("digest") ||
    t.get("status") !== "completed" ||
    t.get("operation") !==
      id + ":generate" ||
    receipt !==
      j.get(
        "workflow.receipts.generate"
      ) ||
    !/^[a-f0-9]{64}$/.test(key)
  ) {
    throw Error(
      "Unverified website generation"
    );
  }

  const moduleIds =
    design.modules.map(
      (
        item: {
          id: string;
        }
      ) => item.id
    );

  const plan: Plan =
    websiteSourcePlan(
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

  const paths =
    plan.files.map(
      f => f.path
    );

  if (
    m.get("total") !== paths.length ||
    m.get("completed") !==
      paths.length ||
    m.get("plan.files")?.some(
      (
        f: {
          path: string;
        },

        i: number
      ) =>
        f.path !== paths[i]
    ) ||
    m.get(
      "plan.files"
    )?.length !== paths.length
  ) {
    throw Error(
      "Manifest mismatch"
    );
  }

  const files =
    new Map<string, string>();

  const hashes: string[] = [];

  let bytes = 0;

  for (
    const path of paths
  ) {
    const record =
      await manifest.collection(
        "files"
      ).doc(
        hash(path)
      ).get();

    const source =
      record.get("source");

    if (
      record.get("path") !== path ||
      record.get("status") !==
        "complete" ||
      record.get(
        "fingerprint"
      ) !== hash([
        key,
        hashes.length,
        hashes
      ]) ||
      typeof source !== "string" ||
      Buffer.byteLength(source) >
        200000 ||
      record.get("digest") !==
        hash(source)
    ) {
      throw Error(
        "Invalid source " + path
      );
    }

    bytes +=
      Buffer.byteLength(source);

    if (bytes > 8000000) {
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
      hash([
        key,
        hashes
      ])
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

    status:
      findings.length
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
        ) !==
          j.get(
            "workflow.receipts.design"
          )
      ) {
        throw Error(
          "Generation changed"
        );
      }

      tx.set(
        artifacts.doc(
          "inspection-v1"
        ),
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
