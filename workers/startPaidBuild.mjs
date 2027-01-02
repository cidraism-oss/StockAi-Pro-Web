import {
  execFileSync
} from "node:child_process";

import {
  pathToFileURL
} from "node:url";

import {
  loadService
} from "./startWebsite.mjs";

import {
  checkPaid
} from "./paidBuild.mjs";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   PAID REVISION TESTING WORKER
   ========================================== */

export async function startPaidBuild(
  image,

  signal
) {
  /* ========================================
     VERIFY WORKER OPERATING ENVIRONMENT
     ======================================== */

  if (
    process.platform !== "linux" ||

    !process.getuid?.() ||

    !/^[a-f0-9]{64}$/.test(
      image ?? ""
    )
  ) {
    throw Error(
      "Invalid runner"
    );
  }

  /* ========================================
     VERIFY ISOLATED EXECUTION PLATFORM
     ======================================== */

  const inspect = (...args) =>
    execFileSync(
      "/usr/bin/podman",

      args,

      {
        encoding:
          "utf8",

        timeout:
          15000,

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
      "Unverified runner"
    );
  }

  /* ========================================
     LOAD EXISTING WEBSITE WORKER SERVICES
     ======================================== */

  const {
    poll,

    preflight
  } = await loadService({
    conversion:
      true
  });

  const {
    database
  } = await import(
    "../src/lib/store.ts"
  );

  /* ========================================
     LOAD DEVELOPMENT VERIFICATION MODULES
     ======================================== */

  const api = {
    ...await import(
      "../src/lib/productionAccess.ts"
    ),

    ...await import(
      "../src/lib/buildGuard.ts"
    ),

    ...await import(
      "./isolatedChecks.ts"
    )
  };

  /* ========================================
     VERIFY RUNNER READINESS
     ======================================== */

  await preflight(
    image,

    signal
  );

  const db =
    database();

  try {
    /* ======================================
       CONTINUOUS DEVELOPMENT JOB PROCESSING
       ====================================== */

    await poll(
      signal,

      () =>
        checkPaid(
          db,

          image,

          signal,

          api
        )
    );
  } finally {
    await db.terminate();
  }
}

/* ==========================================
   DIRECT WORKER STARTUP
   ========================================== */

if (
  process.argv[1] &&

  pathToFileURL(
    process.argv[1]
  ).href === import.meta.url
) {
  const controller =
    new AbortController();

  const stop = () =>
    controller.abort();

  /* GRACEFUL SHUTDOWN */

  process.once(
    "SIGINT",

    stop
  );

  process.once(
    "SIGTERM",

    stop
  );

  try {
    await startPaidBuild(
      process.argv[2],

      controller.signal
    );
  } catch {
    if (!controller.signal.aborted) {
      console.error(
        "Paid revision checker stopped."
      );

      process.exitCode = 1;
    }
  }
}
