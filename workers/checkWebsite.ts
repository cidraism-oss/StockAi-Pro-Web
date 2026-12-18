import ts from "typescript";

import {
  posix
} from "node:path";

import {
  createHash
} from "node:crypto";

import {
  readFileSync
} from "node:fs";

// Run only inside the disposable checker
// with trusted dependencies.

const root =
  process.cwd();

const request = JSON.parse(
  readFileSync(
    0,
    "utf8"
  )
);

const {
  digest,
  base,
  files
} = request;

if (
  typeof base !== "string" ||
  !/^source-v1-[a-f0-9]{64}$/.test(
    base
  ) ||
  !Array.isArray(files) ||
  !files.length ||
  files.length > 512 ||
  createHash("sha256")
    .update(
      JSON.stringify([
        base,
        files
      ])
    )
    .digest("hex") !== digest
) {
  throw Error(
    "Invalid source snapshot"
  );
}

const virtual =
  new Map<string, string>();

const dirs =
  new Set([
    root
  ]);

let bytes = 0;

for (const pair of files) {
  if (
    !Array.isArray(pair) ||
    pair.length !== 2
  ) {
    throw Error(
      "Invalid file"
    );
  }

  const [
    path,
    source
  ] = pair;

  if (
    typeof path !== "string" ||
    path.length > 300 ||
    !/^(package\.json|tsconfig\.json|(?:src|tests)\/(?:[\w-]+\/)*[\w.-]+\.(?:tsx?|css))$/.test(
      path
    ) ||
    typeof source !== "string" ||
    Buffer.byteLength(source) >
      200000 ||
    source.includes("\0")
  ) {
    throw Error(
      "Invalid file"
    );
  }

  const name =
    root + "/" + path;

  bytes +=
    Buffer.byteLength(source);

  if (
    bytes > 8000000 ||
    virtual.has(name)
  ) {
    throw Error(
      "Invalid file set"
    );
  }

  virtual.set(
    name,
    source
  );

  for (
    let dir = posix.dirname(name);
    dir !== root;
    dir = posix.dirname(dir)
  ) {
    dirs.add(dir);
  }
}

const names = [
  ...virtual.keys()
].filter(
  name =>
    /\.tsx?$/.test(name)
);

if (
  !virtual.has(
    root + "/src/app/page.tsx"
  ) ||
  !virtual.has(
    root + "/src/app/layout.tsx"
  ) ||
  !virtual.has(
    root + "/tests/website.test.ts"
  )
) {
  throw Error(
    "Incomplete website"
  );
}

const options:
  ts.CompilerOptions = {
    noEmit: true,

    strict: true,

    skipLibCheck: true,

    isolatedModules: true,

    target:
      ts.ScriptTarget.ES2022,

    module:
      ts.ModuleKind.ESNext,

    moduleResolution:
      ts.ModuleResolutionKind.Bundler,

    jsx:
      ts.JsxEmit.Preserve,

    esModuleInterop: true,

    baseUrl: root,

    paths: {
      "@/*": [
        "src/*"
      ]
    },

    types: [
      "node",
      "react",
      "react-dom"
    ]
  };

const deps =
  root + "/node_modules";

const trusted = (
  name: string
) => {
  const path =
    posix.resolve(
      root,
      name
    );

  return (
    path === deps ||
    path.startsWith(
      deps + "/"
    )
  );
};

const host =
  ts.createCompilerHost(
    options
  );

host.getCurrentDirectory =
  () => root;

host.getDefaultLibLocation =
  () =>
    deps + "/typescript/lib";

host.getDefaultLibFileName =
  opts =>
    deps +
    "/typescript/lib/" +
    ts.getDefaultLibFileName(
      opts
    );

host.realpath =
  name =>
    posix.resolve(
      root,
      name
    );

host.fileExists =
  name =>
    virtual.has(name) ||
    (
      trusted(name) &&
      ts.sys.fileExists(name)
    );

host.directoryExists =
  name =>
    dirs.has(name) ||
    (
      trusted(name) &&
      ts.sys.directoryExists(name)
    );

host.getDirectories =
  name =>
    trusted(name)
      ? ts.sys.getDirectories(name)
      : [];

host.readDirectory =
  () => [];

host.readFile =
  name =>
    virtual.get(name) ??
    (
      trusted(name)
        ? ts.sys.readFile(name)
        : undefined
    );

host.getSourceFile = (
  name,
  target
) => {
  const text =
    host.readFile(name);

  return text === undefined
    ? undefined
    : ts.createSourceFile(
        name,
        text,
        target
      );
};

host.writeFile = () => {
  throw Error(
    "Output disabled"
  );
};

const program =
  ts.createProgram(
    names,
    options,
    host
  );

const failures =
  ts.getPreEmitDiagnostics(
    program
  ).filter(
    d =>
      d.category ===
      ts.DiagnosticCategory.Error
  );

const errors =
  failures
    .slice(0, 50)
    .map(
      d => ({
        path:
          d.file &&
          virtual.has(
            d.file.fileName
          )
            ? posix.relative(
                root,
                d.file.fileName
              )
            : "compiler",

        code:
          "TS" + d.code,

        line:
          d.file &&
          d.start !== undefined
            ? d.file
                .getLineAndCharacterOfPosition(
                  d.start
                ).line + 1
            : 1
      })
    );

process.stdout.write(
  JSON.stringify({
    digest,

    stage: "typecheck",

    passed:
      failures.length === 0,

    errors
  })
);
