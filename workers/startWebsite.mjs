import {
  registerHooks,
  stripTypeScriptTypes
} from "node:module";

import {
  readFileSync
} from "node:fs";

import {
  pathToFileURL
} from "node:url";

/* ==========================================
   STOCKAI-PRO
   WEBSITE WORKER SERVICE LOADER
   ========================================== */

const roots = [
  "./",

  "../src/lib/"
].map(
  (path) =>
    new URL(
      path,
      import.meta.url
    ).href
);

const local = (url) =>
  roots.some(
    (root) =>
      url?.startsWith(root)
  );

/* ==========================================
   LOAD WEBSITE ENGINE SERVICES
   ========================================== */

export async function loadService({
  conversion = false
} = {}) {
  const hooks = registerHooks({
    /* ======================================
       RESOLVE LOCAL WEBSITE ENGINE MODULES
       ====================================== */

    resolve(
      name,
      context,
      next
    ) {
      if (
        local(context.parentURL)
      ) {
        /* SERVER-ONLY MODULE COMPATIBILITY */

        if (name === "server-only") {
          return {
            shortCircuit: true,

            url:
              "data:text/javascript,export%20%7B%7D"
          };
        }

        /* ==================================
           RESOLVE EXTENSIONLESS TYPESCRIPT

           Preserve existing JavaScript
           module file extensions.
           ================================== */

        if (
          name.startsWith(".") &&

          !name.endsWith(".ts") &&

          !name.endsWith(".mjs")
        ) {
          const url = new URL(
            name + ".ts",
            context.parentURL
          ).href;

          if (local(url)) {
            return {
              shortCircuit: true,

              url
            };
          }
        }
      }

      return next(
        name,
        context
      );
    },

    /* ======================================
       LOAD LOCAL TYPESCRIPT SOURCE
       ====================================== */

    load(
      url,
      context,
      next
    ) {
      if (
        !local(url) ||

        !url.endsWith(".ts")
      ) {
        return next(
          url,
          context
        );
      }

      const source =
        stripTypeScriptTypes(
          readFileSync(
            new URL(url),
            "utf8"
          )
        );

      return {
        shortCircuit: true,

        format: "module",

        source
      };
    }
  });

  try {
    /* ======================================
       EXISTING BUSINESS REPLY SERVICE
       ====================================== */

    await import(
      "./businessReply.ts"
    );

    /* ======================================
       EXISTING ASSISTANT LEARNING SERVICE
       ====================================== */

    await import(
      "../src/lib/assistantLearning.ts"
    );

    /* ======================================
       OPTIONAL PRODUCTION CONVERSION SERVICE

       Load while the local TypeScript hooks
       remain available.
       ====================================== */

    if (conversion) {
      await import(
        "../src/lib/convertWebsiteSource.ts"
      );
    }

    /* ======================================
       EXISTING WEBSITE EXECUTION SERVICE
       ====================================== */

    return await import(
      "./websiteService.ts"
    );
  } finally {
    /* REMOVE TEMPORARY MODULE HOOKS */

    hooks.deregister();
  }
}

/* ==========================================
   DIRECT WEBSITE WORKER STARTUP
   ========================================== */

if (
  process.argv[1] &&

  pathToFileURL(
    process.argv[1]
  ).href === import.meta.url
) {
  const stop =
    new AbortController();

  const drain = () =>
    stop.abort();

  /* ENABLE GRACEFUL WORKER SHUTDOWN */

  process.on(
    "SIGINT",
    drain
  );

  process.on(
    "SIGTERM",
    drain
  );

  try {
    /* LOAD EXISTING WEBSITE ENGINE */

    const {
      start
    } = await loadService();

    /* START WEBSITE PROCESSING */

    await start(
      process.argv.slice(2),
      stop.signal
    );
  } catch {
    console.error(
      "Website service stopped. Check Node, mode, image, Podman and Firebase."
    );

    process.exitCode = 1;
  } finally {
    process.off(
      "SIGINT",
      drain
    );

    process.off(
      "SIGTERM",
      drain
    );
  }
}
