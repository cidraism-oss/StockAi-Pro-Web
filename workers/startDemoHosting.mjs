import {
  execFileSync
} from "node:child_process";

import {
  setTimeout as wait
} from "node:timers/promises";

import {
  pathToFileURL
} from "node:url";

import {
  loadService
} from "./startWebsite.mjs";

import {
  hostOne
} from "./demoLifecycle.mjs";

export async function hostingAPI() {
  await loadService();

  const {
    database
  } = await import(
    "../src/lib/store.ts"
  );

  const {
    readDemoPackage
  } = await import(
    "../src/lib/packageWorker.ts"
  );

  const {
    enabled,
    validId
  } = await import(
    "../src/lib/engineQueue.ts"
  );

  const {
    safeId
  } = await import(
    "../src/lib/projectFinance.ts"
  );

  const {
    productId
  } = await import(
    "../src/lib/productLinks.ts"
  );

  return {
    database,

    readDemoPackage,

    enabled,

    validId,

    safeId,

    productId
  };
}

export async function runHosting(
  mode,
  image,
  signal
) {
  if (
    !["test", "live"].includes(
      mode
    ) ||

    !/^[a-f0-9]{64}$/.test(
      image
    ) ||

    process.platform !== "linux" ||

    !process.getuid?.()
  ) {
    throw Error(
      "Invalid host"
    );
  }

  const inspect = (
    ...args
  ) =>
    execFileSync(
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
      "Unverified hosting environment"
    );
  }

  const slots =
    process.env.STOCKAI_PREVIEW_SLOTS ??
    "1";

  if (
    !/^[1-8]$/.test(slots)
  ) {
    throw Error(
      "Invalid preview capacity"
    );
  }

  const api =
    await hostingAPI();

  const db =
    api.database();

  try {
    await runSlots(
      Number(slots),

      signal,

      () =>
        hostOne(
          db,

          mode,

          image,

          signal,

          api
        )
    );
  } finally {
    await db.terminate();
  }
}

export async function runSlots(
  count,
  signal,
  work
) {
  if (
    !Number.isInteger(count) ||

    count < 1 ||

    count > 8
  ) {
    throw Error(
      "Invalid capacity"
    );
  }

  async function slot() {
    while (!signal.aborted) {
      let delay = 5000;

      try {
        const state =
          await work();

        if (state !== "idle") {
          console.info(
            "Demo hosting",

            state
          );
        }

        if (
          state === "paused" ||

          state === "verified"
        ) {
          delay = 30000;
        }
      } catch {
        console.error(
          "Demo hosting temporarily unavailable"
        );

        delay = 30000;
      }

      await wait(
        delay,

        undefined,

        {
          signal
        }
      ).catch(() => {});
    }
  }

  await Promise.all(
    Array.from(
      {
        length: count
      },

      slot
    )
  );
}

if (
  process.argv[1] &&

  pathToFileURL(
    process.argv[1]
  ).href === import.meta.url
) {
  const stop =
    new AbortController();

  process.once(
    "SIGINT",

    () => stop.abort()
  );

  process.once(
    "SIGTERM",

    () => stop.abort()
  );

  try {
    await runHosting(
      process.argv[2],

      process.argv[3],

      stop.signal
    );
  } catch {
    console.error(
      "Check hosting mode, image, rootless Podman and Firebase."
    );

    process.exitCode = 1;
  }
}
