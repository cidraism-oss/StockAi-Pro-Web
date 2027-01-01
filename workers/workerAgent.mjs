import {
  registerHooks,
  stripTypeScriptTypes
} from "node:module";

import {
  readFileSync
} from "node:fs";

import {
  execFileSync
} from "node:child_process";

import {
  pathToFileURL
} from "node:url";

import {
  setTimeout as sleep
} from "node:timers/promises";

import {
  createServer
} from "node:http";

import {
  loadService
} from "./startWebsite.mjs";

const {
  preflight
} = await loadService();

const root = new URL(
  "../src/lib/",
  import.meta.url
).href;

const hooks = registerHooks({
  resolve(
    name,
    ctx,
    next
  ) {
    if (
      ctx.parentURL?.startsWith(root)
    ) {
      if (name === "server-only") {
        return {
          shortCircuit: true,

          url:
            "data:text/javascript,export%20%7B%7D"
        };
      }

      if (
        name.startsWith("./") &&
        !name.endsWith(".ts")
      ) {
        const url = new URL(
          name + ".ts",
          ctx.parentURL
        ).href;

        if (url.startsWith(root)) {
          return {
            shortCircuit: true,

            url
          };
        }
      }
    }

    return next(name, ctx);
  },

  load(
    url,
    ctx,
    next
  ) {
    if (
      !url.startsWith(root) ||

      !url.endsWith(".ts")
    ) {
      return next(url, ctx);
    }

    return {
      shortCircuit: true,

      format: "module",

      source:
        stripTypeScriptTypes(
          readFileSync(
            new URL(url),
            "utf8"
          ),

          {
            mode: "transform"
          }
        )
    };
  }
});

const lib = name =>
  import(
    root + name + ".ts"
  );

const {
  database
} = await lib("store");

const {
  heartbeat,
  heartbeatMs
} = await lib("workerCapacity");

const {
  maintain
} = await lib("workerLeases");

const {
  dispatchWebsite
} = await lib("websiteDispatch");

const {
  validHash,
  validLimit,
  validWorker
} = await lib("workerRegistry");

const {
  assistantHandler
} = await lib("assistantWorker");

const {
  voiceHandler
} = await lib("voiceWorker");

const {
  financeHandler
} = await lib("financeWorker");

const {
  packageHandler
} = await lib("packageWorker");

const {
  runWebsiteJob
} = await import(
  "./websiteWorker.ts"
);

hooks.deregister();

const register = (
  db,
  id,
  token
) => ({
  assistant:
    assistantHandler(
      db,
      id,
      token
    ),

  voice:
    voiceHandler(
      db,
      id,
      token
    ),

  finance:
    financeHandler(
      db,
      id,
      token
    ),

  packageDemo:
    packageHandler(
      db,
      id,
      token
    )
});

export function poolFor(
  db,
  key
) {
  return {
    claim: (
      tx,
      job,
      token
    ) =>
      dispatchWebsite(
        db,
        tx,
        key,
        key.mode,
        key.image,
        job,
        token
      ),

    renew: (
      id,
      token,
      release
    ) =>
      maintain(
        db,
        key,
        id,
        token,
        release
      )
  };
}

export async function startAgent(
  [
    mode,
    image,
    ...extra
  ],

  signal
) {
  const id =
    process.env.WEBSITE_WORKER_ID;

  const secret =
    process.env.WEBSITE_WORKER_SECRET;

  const limit = Number(
    process.env.WEBSITE_WORKER_CAPACITY ??
      1
  );

  const port = Number(
    process.env.WEBSITE_WORKER_HEALTH_PORT ??
      0
  );

  const bearer =
    process.env.WEBSITE_POOL_TOKEN;

  if (
    extra.length ||

    !validWorker(id) ||

    !validHash(secret) ||

    !validHash(image) ||

    !validLimit(limit) ||

    ![
      "test",
      "live"
    ].includes(mode) ||

    !bearer ||

    !Number.isInteger(port) ||

    port < 0 ||

    port > 65535 ||

    process.platform !== "linux" ||

    !process.getuid?.()
  ) {
    throw Error(
      "Invalid agent configuration"
    );
  }

  const inspect = (...args) =>
    execFileSync(
      "/usr/bin/podman",

      args,

      {
        encoding: "utf8",

        timeout: 15000,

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
      "Runner verification failed"
    );
  }

  await preflight(
    image,
    signal
  );

  const db = database();

  const key = {
    id,
    secret,
    mode,
    image
  };

  const pool = poolFor(
    db,
    key
  );

  const active = new Set();

  let verified = Date.now();

  let seen = 0;

  let free = 0;

  let next = 0;

  const server = createServer(
    (req, res) => {
      res.setHeader(
        "Cache-Control",
        "no-store"
      );

      if (
        req.url !== "/health" ||

        req.method !== "GET" ||

        req.headers.authorization !==
          "Bearer " + bearer
      ) {
        res.writeHead(403);

        res.end();

        return;
      }

      const ready =
        !signal.aborted &&

        Date.now() - seen < 60000 &&

        Date.now() - verified <
          1800000;

      res.writeHead(
        ready ? 200 : 503,

        {
          "Content-Type":
            "application/json"
        }
      );

      res.end(
        JSON.stringify({
          service: "workers",

          ready
        })
      );
    }
  );

  try {
    if (port) {
      await new Promise(
        (resolve, reject) => {
          server.once(
            "error",
            reject
          );

          server.listen(
            port,

            "127.0.0.1",

            resolve
          );
        }
      );
    }

    while (
      !signal.aborted ||
      active.size
    ) {
      try {
        if (Date.now() >= next) {
          const result =
            await heartbeat(
              db,

              key,

              signal.aborted
                ? 0
                : limit
            );

          seen = Date.now();

          next =
            seen + heartbeatMs;

          free =
            result.available;
        }

        if (
          !signal.aborted &&

          Date.now() - verified >=
            1800000
        ) {
          if (!active.size) {
            await preflight(
              image,
              signal
            );

            verified = Date.now();

            next = 0;
          }
        } else if (
          !signal.aborted &&

          free > 0 &&

          active.size < limit
        ) {
          free--;

          const task =
            runWebsiteJob(
              db,

              mode,

              image,

              register,

              pool
            )
              .then(r => {
                if (
                  r.state ===
                    "completed" ||

                  r.state ===
                    "failed"
                ) {
                  next = 0;
                }
              })

              .catch(() =>
                console.error(
                  "Website job interrupted. Check recovery status."
                )
              )

              .finally(() =>
                active.delete(task)
              );

          active.add(task);
        }
      } catch {
        free = 0;

        seen = 0;

        next = Date.now() + 10000;

        console.error(
          "Worker unavailable. Check authorisation and service status."
        );
      }

      await sleep(1000);
    }
  } finally {
    if (server.listening) {
      server.close();
    }

    await Promise.allSettled([
      ...active
    ]);

    await heartbeat(
      db,
      key,
      0
    ).catch(() => {});

    await db.terminate();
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

  for (
    const sig of [
      "SIGINT",
      "SIGTERM"
    ]
  ) {
    process.once(
      sig,

      () => stop.abort()
    );
  }

  try {
    await startAgent(
      process.argv.slice(2),

      stop.signal
    );
  } catch {
    console.error(
      "Agent startup failed. Verify configuration and rootless checker."
    );

    process.exitCode = 1;
  }
}
