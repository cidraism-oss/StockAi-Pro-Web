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

const roots = [
  "./",

  "../src/lib/"
].map(
  path =>
    new URL(
      path,

      import.meta.url
    ).href
);

const local = url =>
  roots.some(
    root =>
      url?.startsWith(root)
  );

export async function loadService() {
  const hooks = registerHooks({
    resolve(
      name,

      context,

      next
    ) {
      if (
        local(
          context.parentURL
        )
      ) {
        if (
          name === "server-only"
        ) {
          return {
            shortCircuit: true,

            url:
              "data:text/javascript,export%20%7B%7D"
          };
        }

        if (
          name.startsWith(".") &&

          !name.endsWith(".ts")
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
    await import(
      "./businessReply.ts"
    );

    await import(
      "../src/lib/assistantLearning.ts"
    );

    return await import(
      "./websiteService.ts"
    );
  } finally {
    hooks.deregister();
  }
}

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

  process.on(
    "SIGINT",

    drain
  );

  process.on(
    "SIGTERM",

    drain
  );

  try {
    const {
      start
    } = await loadService();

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
