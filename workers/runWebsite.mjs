import {
  createHash
} from "node:crypto";

import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  symlinkSync,
  writeFileSync
} from "node:fs";

import {
  dirname,
  join
} from "node:path";

import {
  spawnSync
} from "node:child_process";

// Container entry point only.
// Never run customer code on the web server.

const stage =
  process.argv[2];

if (
  ![
    "build",
    "test"
  ].includes(stage) ||
  process.cwd() !== "/opt/check" ||
  process.getuid() !== 1000
) {
  throw Error(
    "Incorrect runner"
  );
}

const {
  base,
  digest,
  files
} = JSON.parse(
  readFileSync(
    0,
    "utf8"
  )
);

if (
  !/^source-v1-[a-f0-9]{64}$/.test(
    base
  ) ||
  !Array.isArray(files) ||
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
    "Invalid snapshot"
  );
}

const cwd =
  mkdtempSync("/tmp/site-");

const seen =
  new Set();

let bytes = 0;

for (const pair of files) {
  if (
    !Array.isArray(pair) ||
    pair.length !== 2
  ) {
    throw Error(
      "Invalid pair"
    );
  }

  const [
    path,
    text
  ] = pair;

  if (
    typeof path !== "string" ||
    path.length > 300 ||
    seen.has(path) ||
    !/^(package\.json|tsconfig\.json|(?:src|tests)\/(?:[\w-]+\/)*[\w.-]+\.(?:tsx?|css))$/.test(
      path
    ) ||
    typeof text !== "string" ||
    text.includes("\0") ||
    Buffer.byteLength(text) > 200000
  ) {
    throw Error(
      "Invalid file"
    );
  }

  seen.add(path);

  bytes +=
    Buffer.byteLength(text);

  if (bytes > 8000000) {
    throw Error(
      "Snapshot too large"
    );
  }

  const target = join(
    cwd,
    path
  );

  mkdirSync(
    dirname(target),
    {
      recursive: true
    }
  );

  writeFileSync(
    target,
    text,
    {
      flag: "wx"
    }
  );
}

for (const path of [
  "package.json",
  "tsconfig.json",
  "src/app/layout.tsx",
  "src/app/page.tsx",
  "tests/website.test.ts"
]) {
  if (!seen.has(path)) {
    throw Error(
      "Missing required file"
    );
  }
}

symlinkSync(
  "/opt/check/node_modules",

  join(
    cwd,
    "node_modules"
  ),

  "dir"
);

const args =
  stage === "build"
    ? [
        "/opt/check/node_modules/next/dist/bin/next",

        "build"
      ]
    : [
        "--test",

        "tests/website.test.ts"
      ];

const result =
  spawnSync(
    process.execPath,

    args,

    {
      cwd,

      stdio: "ignore",

      timeout: 100000,

      killSignal: "SIGKILL",

      env: {
        PATH:
          "/usr/local/bin:/usr/bin:/bin",

        HOME: cwd,

        CI: "1",

        NEXT_TELEMETRY_DISABLED: "1"
      }
    }
  );

if (
  result.error ||
  result.status !== 0
) {
  process.exit(1);
}
