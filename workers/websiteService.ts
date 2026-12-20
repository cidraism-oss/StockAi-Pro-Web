import "server-only";

import { createHash } from "node:crypto";

import { execFileSync } from "node:child_process";

import {
  setTimeout as sleep
} from "node:timers/promises";

import {
  isolatedCheck
} from "./isolatedChecks";

import {
  database
} from "../src/lib/store";

import {
  assistantHandler
} from "../src/lib/assistantWorker";

import {
  voiceHandler
} from "../src/lib/voiceWorker";

import {
  financeHandler
} from "../src/lib/financeWorker";

import {
  packageHandler
} from "../src/lib/packageWorker";

import {
  runWebsiteJob,
  type Register
} from "./websiteWorker";

const register: Register = (
  db,
  id,
  token
) => ({
  assistant: assistantHandler(
    db,
    id,
    token
  ),

  voice: voiceHandler(
    db,
    id,
    token
  ),

  finance: financeHandler(
    db,
    id,
    token
  ),

  packageDemo: packageHandler(
    db,
    id,
    token
  )
});

export async function preflight(
  image: string,

  signal: AbortSignal,

  check = isolatedCheck
) {
  signal.throwIfAborted();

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

      'import test from "node:test"; import assert from "node:assert/strict"; import {readFileSync} from "node:fs"; test("page",()=>assert.ok(readFileSync("src/app/page.tsx","utf8").includes("<main>Ready</main>")));'
    ]
  ]);

  const hash = (
    value: unknown
  ) =>
    createHash("sha256")
      .update(
        JSON.stringify(value)
      )
      .digest("hex");

  const base =
    "source-v1-" +
    hash([...files]);

  const digest = hash([
    base,

    [...files]
  ]);

  const result = await check(
    image,

    base
  )({
    files,

    digest,

    signal
  });

  signal.throwIfAborted();

  if (
    result.passed !== true ||

    result.digest !== digest ||

    result.errors.length
  ) {
    throw Error(
      "Website runner verification failed"
    );
  }
}

export async function poll(
  signal: AbortSignal,

  once: () => ReturnType<
    typeof runWebsiteJob
  >
) {
  let delay = 1000;

  let previous = "";

  while (!signal.aborted) {
    let wait = 0;

    try {
      const {
        state
      } = await once();

      if (state === "unconfigured") {
        throw Error();
      }

      if (
        state !== previous ||

        ![
          "idle",
          "disabled"
        ].includes(state)
      ) {
        console.info(
          "Website worker",
          state
        );
      }

      previous = state;

      delay = 1000;

      if (state === "idle") {
        wait = 5000;
      }

      if (state === "disabled") {
        wait = 30000;
      }

      if (
        state === "failed" ||

        state === "held"
      ) {
        wait = 1000;
      }
    } catch {
      previous = "";

      wait = delay;

      delay = Math.min(
        60000,

        delay * 2
      );

      console.error(
        "Website worker unavailable. Next poll in ms",

        wait
      );
    }

    if (
      wait &&

      !signal.aborted
    ) {
      try {
        await sleep(
          wait,

          undefined,

          {
            signal
          }
        );
      } catch (error) {
        if (!signal.aborted) {
          throw error;
        }
      }
    }
  }
}

export async function start(
  args: string[],

  signal: AbortSignal
) {
  const [
    mode,
    image
  ] = args;

  if (
    args.length !== 2 ||

    (
      mode !== "test" &&

      mode !== "live"
    ) ||

    !/^[a-f0-9]{64}$/.test(image)
  ) {
    throw Error(
      "Invalid worker arguments"
    );
  }

  if (
    process.platform !== "linux" ||

    !process.getuid?.()
  ) {
    throw Error(
      "Non-root Linux account required"
    );
  }

  const inspect = (
    ...args: string[]
  ) => execFileSync(
    "/usr/bin/podman",

    args,

    {
      encoding: "utf8",

      timeout: 15000,

      stdio: [
        "ignore",
        "pipe",
        "ignore"
      ],

      env: {
        NODE_ENV:
          "production",

        PATH:
          "/usr/bin:/bin",

        HOME:
          process.env.HOME,

        XDG_RUNTIME_DIR:
          process.env.XDG_RUNTIME_DIR
      }
    }
  ).trim();

  if (
    inspect(
      "info",

      "--format",

      "{{.Host.Security.Rootless}}"
    ) !== "true" ||

    inspect(
      "image",

      "inspect",

      "--format",

      "{{.Id}}",

      image
    ).replace(
      /^sha256:/,

      ""
    ) !== image
  ) {
    throw Error(
      "Runner verification failed"
    );
  }

  signal.throwIfAborted();

  await preflight(
    image,

    signal
  );

  console.info(
    "Website runner verified",

    mode
  );

  let verified =
    performance.now();

  const db = database();

  try {
    await poll(
      signal,

      async () => {
        if (
          performance.now() -
            verified >= 1800000
        ) {
          await preflight(
            image,

            signal
          );

          verified =
            performance.now();
        }

        signal.throwIfAborted();

        return runWebsiteJob(
          db,

          mode,

          image,

          register
        );
      }
    );
  } finally {
    await db.terminate();
  }
}
