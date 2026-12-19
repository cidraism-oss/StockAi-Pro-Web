import "server-only";

import {
  createHash,
  randomUUID
} from "node:crypto";

import {
  spawn,
  execFile
} from "node:child_process";

import type {
  Firestore
} from "firebase-admin/firestore";

import type {
  Handlers
} from "../src/lib/coreTasks";

import {
  repairHandler,
  type IsolatedCheck
} from "../src/lib/repairWorker";

const hash = (
  value: unknown
) =>
  createHash("sha256")
    .update(
      JSON.stringify(value)
    )
    .digest("hex");

type Stage =
  | "typecheck"
  | "build"
  | "test";

const podman =
  "/usr/bin/podman";

async function run(
  image: string,
  stage: Stage,
  input: string,
  signal: AbortSignal
) {
  signal.throwIfAborted();

  if (
    process.platform !== "linux" ||
    !process.getuid?.() ||
    !/^[a-f0-9]{64}$/.test(image)
  ) {
    throw Error(
      "Rootless Linux runner and pinned image ID required"
    );
  }

  const name =
    "stockai-" +
    randomUUID();

  const env:
    NodeJS.ProcessEnv = {
      NODE_ENV:
        "production",

      PATH:
        "/usr/bin:/bin",

      HOME:
        process.env.HOME,

      XDG_RUNTIME_DIR:
        process.env.XDG_RUNTIME_DIR
    };

  const args = [
    "run",

    "--rm",

    "--interactive",

    "--pull=never",

    "--name",

    name,

    "--network=none",

    "--http-proxy=false",

    "--read-only",

    "--read-only-tmpfs=false",

    "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=512m,mode=1777",

    "--cap-drop=all",

    "--security-opt=no-new-privileges",

    "--user=1000:1000",

    "--memory=2g",

    "--memory-swap=2g",

    "--cpus=2",

    "--pids-limit=128",

    "--timeout=115",

    "--log-driver=none",

    image,

    ...(
      stage === "typecheck"
        ? [
            "checkWebsite.ts"
          ]
        : [
            "runWebsite.mjs",
            stage
          ]
    )
  ];

  return new Promise<string>(
    (resolve, reject) => {
      const child = spawn(
        podman,

        args,

        {
          env,

          stdio: [
            "pipe",
            "pipe",
            "ignore"
          ]
        }
      );

      let output = "";

      let stopped = false;

      const stop = () => {
        if (stopped) {
          return;
        }

        stopped = true;

        child.kill(
          "SIGKILL"
        );

        execFile(
          podman,

          [
            "rm",
            "-f",
            name
          ],

          {
            env,

            timeout: 10000
          },

          () => {}
        );

        reject(
          Error(
            "Isolated check stopped"
          )
        );
      };

      const timer = setTimeout(
        stop,
        125000
      );

      signal.addEventListener(
        "abort",

        stop,

        {
          once: true
        }
      );

      child.on(
        "error",
        stop
      );

      child.stdin.on(
        "error",
        stop
      );

      child.stdout.setEncoding(
        "utf8"
      );

      child.stdout.on(
        "data",

        (chunk: string) => {
          output += chunk;

          if (output.length > 65536) {
            stop();
          }
        }
      );

      child.on(
        "close",

        code => {
          clearTimeout(timer);

          signal.removeEventListener(
            "abort",
            stop
          );

          if (stopped) {
            return;
          }

          if (code !== 0) {
            return reject(
              Error(
                "Isolated " +
                stage +
                " failed"
              )
            );
          }

          resolve(output);
        }
      );

      child.stdin.end(
        input
      );
    }
  );
}

export function isolatedCheck(
  image: string,
  base: string
): IsolatedCheck {
  return async ({
    files,
    digest,
    signal
  }) => {
    const entries = [
      ...files
    ];

    if (
      !/^source-v1-[a-f0-9]{64}$/.test(
        base
      ) ||
      digest !== hash([
        base,
        entries
      ]) ||
      !entries.length ||
      entries.length > 512
    ) {
      throw Error(
        "Source mismatch"
      );
    }

    const input =
      JSON.stringify({
        base,

        digest,

        files: entries
      });

    if (
      Buffer.byteLength(input) >
        16000000
    ) {
      throw Error(
        "Input too large"
      );
    }

    const result = JSON.parse(
      await run(
        image,

        "typecheck",

        input,

        signal
      )
    );

    if (
      result.stage !== "typecheck" ||
      result.digest !== digest ||
      !Array.isArray(result.errors) ||
      result.errors.length > 50 ||
      result.passed !==
        (result.errors.length === 0)
    ) {
      throw Error(
        "Invalid checker response"
      );
    }

    const errors =
      result.errors.map(
        (
          e: {
            path: string;

            code: string;

            line: number;
          }
        ) => {
          if (
            (
              !files.has(e.path) &&
              e.path !== "compiler"
            ) ||
            !/^TS\d{3,6}$/.test(
              e.code
            ) ||
            !Number.isSafeInteger(
              e.line
            ) ||
            e.line < 1
          ) {
            throw Error(
              "Invalid diagnostic"
            );
          }

          return {
            path: e.path,

            code: e.code,

            line: e.line
          };
        }
      );

    if (errors.length) {
      return {
        digest,

        passed: false,

        errors
      };
    }

    await run(
      image,

      "build",

      input,

      signal
    );

    await run(
      image,

      "test",

      input,

      signal
    );

    signal.throwIfAborted();

    return {
      digest,

      passed: true,

      errors: []
    };
  };
}

// Register these two handlers only
// on the dedicated worker.

export function isolatedHandlers(
  db: Firestore,
  id: string,
  token: string,
  image: string
): Handlers {
  const ticket = (
    base: string
  ) =>
    "runner-v1-" +
    hash([
      image,
      base
    ]);

  return {
    isolation: async ({
      build,
      receipts,
      signal
    }) => {
      const base =
        receipts.generate;

      if (
        !base ||
        build.engine !== "website" ||
        build.scope?.delivery !==
          "demo"
      ) {
        throw Error(
          "Website demo required"
        );
      }

      const files = new Map([
        [
          "package.json",

          '{"private":true,"type":"module"}'
        ],

        [
          "tsconfig.json",

          '{"compilerOptions":{"strict":true,"jsx":"preserve","moduleResolution":"bundler","module":"esnext"}}'
        ],

        [
          "src/app/layout.tsx",

          "export default function Layout({children}:{children:React.ReactNode}){return <html><body>{children}</body></html>}"
        ],

        [
          "src/app/page.tsx",

          "export default function Page(){return <main>Ready</main>}"
        ],

        [
          "tests/website.test.ts",

          'import test from "node:test"; test("ready",()=>{});'
        ]
      ]);

      const result =
        await isolatedCheck(
          image,
          base
        )({
          files,

          digest: hash([
            base,

            [...files]
          ]),

          signal
        });

      if (!result.passed) {
        throw Error(
          "Runner self-test failed"
        );
      }

      return {
        ok: true,

        receipt:
          ticket(base)
      };
    },

    tests: async work => {
      const base =
        work.receipts.generate;

      if (
        !base ||
        work.receipts.isolation !==
          ticket(base)
      ) {
        throw Error(
          "Runner changed"
        );
      }

      return repairHandler(
        db,

        id,

        token,

        isolatedCheck(
          image,
          base
        )
      )(work);
    }
  };
}
