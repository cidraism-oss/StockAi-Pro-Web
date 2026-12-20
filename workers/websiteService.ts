import "server-only";

import { execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

import { database } from "../src/lib/store";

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
      const { state } = await once();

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

    if (wait && !signal.aborted) {
      try {
        await sleep(
          wait,
          undefined,
          { signal }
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
  const [mode, image] = args;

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
        NODE_ENV: "production",

        PATH: "/usr/bin:/bin",

        HOME: process.env.HOME,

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

  const db = database();

  try {
    await poll(
      signal,

      () => runWebsiteJob(
        db,
        mode,
        image,
        register
      )
    );
  } finally {
    await db.terminate();
  }
}
