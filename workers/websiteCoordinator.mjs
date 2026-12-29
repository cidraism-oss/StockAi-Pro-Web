import {
  execFileSync
} from "node:child_process";

import {
  once
} from "node:events";

import {
  mkdtemp,
  rm
} from "node:fs/promises";

import {
  tmpdir
} from "node:os";

import {
  join
} from "node:path";

import {
  setTimeout as sleep
} from "node:timers/promises";

import {
  pathToFileURL
} from "node:url";

import {
  loadService
} from "./startWebsite.mjs";

import {
  gateway
} from "./websiteGateway.mjs";

import {
  hostConnected
} from "./websiteHostingService.mjs";

import {
  publicService
} from "./websitePublicService.mjs";

import {
  confirmLive
} from "./websiteLive.mjs";

/* ==========================================
   STOCKAI-PRO
   AUTOMATED WEBSITE HOSTING COORDINATOR
   ========================================== */

const valid = value =>
  typeof value === "string" &&
  /^[a-f0-9]{64}$/.test(value);

const wait = (
  ms,
  signal
) =>
  sleep(
    ms,
    undefined,
    { signal }
  ).catch(() => {});

/* ==========================================
   WEBSITE HOSTING ELIGIBILITY
   ========================================== */

export function eligible(
  row,
  image,
  now
) {
  if (
    !valid(row.id) ||

    row.get("public") !== false ||

    row.get("plan.target.reviewId") !==
      row.id ||

    row.get("plan.target.image") !==
      image
  ) {
    return false;
  }

  const state = row.get("state");

  const until = row.get("leaseUntil");

  return (
    state === "queued" ||

    (
      [
        "starting",
        "private_running"
      ].includes(state) &&

      Number.isSafeInteger(until) &&

      until <= now
    )
  );
}

/* ==========================================
   AUTOMATIC WEBSITE DISCOVERY
   ========================================== */

export async function coordinate({
  db,
  image,
  capacity,
  api,
  signal,
  attach,
  service,
  ids,

  host = hostConnected,

  verify = confirmLive,

  pause = wait
}) {
  if (
    !valid(image) ||

    !Number.isSafeInteger(capacity) ||

    capacity < 1 ||

    capacity > 32 ||

    ids.length
  ) {
    throw Error(
      "Invalid coordinator settings"
    );
  }

  const running = new Map();

  let cursor;

  /* ========================================
     INDIVIDUAL WEBSITE HOSTING SESSION
     ======================================== */

  async function run(id) {
    const local =
      new AbortController();

    const active = AbortSignal.any([
      signal,
      local.signal
    ]);

    let monitor;

    /* ======================================
       LIVE WEBSITE MONITORING
       ====================================== */

    async function watch(session) {
      while (!session.aborted) {
        let delay = 5000;

        try {
          const status = await verify(
            db,
            id,
            api,
            service
          );

          if (status === "live") {
            delay = 15000;
          }
        } catch {
          console.error(
            "Website verification failed",
            id
          );
        }

        await pause(
          delay,
          session
        );
      }
    }

    /* ======================================
       CONNECT APPROVED WEBSITE
       ====================================== */

    try {
      while (!active.aborted) {
        const started = await host(
          db,
          id,
          image,
          active,
          api,

          async site => {
            if (site.id !== id) {
              throw Error(
                "Unexpected website"
              );
            }

            const detach =
              await attach(site);

            monitor = watch(
              AbortSignal.any([
                active,
                site.signal
              ])
            );

            return detach;
          }
        );

        await monitor;

        if (!started) {
          break;
        }

        await pause(
          1000,
          active
        );
      }
    } finally {
      local.abort();

      await monitor;
    }
  }

  /* ========================================
     CONTINUOUS HOSTING QUEUE PROCESSING
     ======================================== */

  try {
    while (!signal.aborted) {
      if (running.size < capacity) {
        try {
          let query = db
            .collection(
              "coreWebsiteRuntimes"
            )
            .where(
              "plan.target.image",
              "==",
              image
            );

          if (cursor) {
            query = query.startAfter(
              cursor
            );
          }

          const page = await query
            .limit(50)
            .get();

          for (const row of page.docs) {
            if (
              signal.aborted ||

              running.size >= capacity
            ) {
              break;
            }

            cursor = row;

            if (
              running.has(row.id) ||

              !eligible(
                row,
                image,
                Date.now()
              )
            ) {
              continue;
            }

            const id = row.id;

            ids.push(id);

            /* ==============================
               START WEBSITE SESSION
               ============================== */

            const task = run(id)
              .catch(() => {
                if (!signal.aborted) {
                  console.error(
                    "Website hosting failed",
                    id
                  );
                }
              })
              .finally(() => {
                running.delete(id);

                const index =
                  ids.indexOf(id);

                if (index >= 0) {
                  ids.splice(
                    index,
                    1
                  );
                }
              });

            running.set(
              id,
              task
            );
          }

          /* ================================
             RESET COMPLETED QUEUE SCAN
             ================================ */

          if (
            page.size < 50 &&

            running.size < capacity
          ) {
            cursor = undefined;
          }
        } catch {
          console.error(
            "Website queue unavailable"
          );

          cursor = undefined;
        }
      }

      /* ====================================
         CHECK FOR NEW WEBSITE PURCHASES
         ==================================== */

      await pause(
        10000,
        signal
      );
    }
  } finally {
    await Promise.allSettled(
      running.values()
    );
  }
}

/* ==========================================
   PRODUCTION HOST INITIALISATION
   ========================================== */

async function main() {
  const [
    ,
    ,
    image,
    limit
  ] = process.argv;

  const capacity = Number(limit);

  if (
    !valid(image) ||

    !Number.isInteger(capacity) ||

    capacity < 1 ||

    capacity > 32 ||

    process.platform !== "linux" ||

    !process.getuid?.() ||

    !process.env.STOCKAI_HTTPS_EDGE_IPS
      ?.trim()
  ) {
    throw Error(
      "Invalid host settings"
    );
  }

  /* ========================================
     VERIFY HOSTING ENVIRONMENT
     ======================================== */

  const inspect = (...args) =>
    execFileSync(
      "/usr/bin/podman",

      args,

      {
        encoding: "utf8",

        timeout: 15000,

        env: {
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
      "Unverified host"
    );
  }

  /* ========================================
     CONTROLLED SHUTDOWN
     ======================================== */

  const stop =
    new AbortController();

  const signal = stop.signal;

  process.once(
    "SIGINT",
    () => stop.abort()
  );

  process.once(
    "SIGTERM",
    () => stop.abort()
  );

  const servers = [];

  let db;

  let dir;

  /* ========================================
     START PRIVATE NETWORK SERVICES
     ======================================== */

  async function listen(
    server,
    ...args
  ) {
    signal.throwIfAborted();

    servers.push(server);

    server.listen(...args);

    await once(
      server,
      "listening"
    );

    server.on(
      "error",

      () => {
        process.exitCode = 1;

        stop.abort();
      }
    );
  }

  try {
    /* ======================================
       LOAD EXISTING WEBSITE ENGINE
       ====================================== */

    const {
      preflight
    } = await loadService();

    const api = await import(
      "../src/lib/productionAccess.ts"
    );

    const {
      database
    } = await import(
      "../src/lib/store.ts"
    );

    await preflight(
      image,
      signal
    );

    db = database();

    /* ======================================
       PRIVATE WEBSITE GATEWAY
       ====================================== */

    const privateHost = gateway(db);

    dir = await mkdtemp(
      join(
        tmpdir(),
        "stockai-"
      )
    );

    const socket = join(
      dir,
      "gateway.sock"
    );

    await listen(
      privateHost.server,
      socket
    );

    /* ======================================
       DYNAMIC WEBSITE REGISTRY
       ====================================== */

    const ids = [];

    const service = publicService(
      db,
      api,
      socket,
      ids
    );

    /* ======================================
       WEBSITE VERIFICATION SERVICE
       ====================================== */

    await listen(
      service.probes,
      8787,
      "127.0.0.1"
    );

    /* ======================================
       PUBLIC WEBSITE DELIVERY SERVICE
       ====================================== */

    await listen(
      service.server,
      8788,
      "127.0.0.1"
    );

    /* ======================================
       AUTOMATED WEBSITE COORDINATION
       ====================================== */

    await coordinate({
      db,

      image,

      capacity,

      api,

      signal,

      attach: privateHost.attach,

      service,

      ids
    });
  } finally {
    /* ======================================
       SHUTDOWN AND RESOURCE CLEANUP
       ====================================== */

    stop.abort();

    for (const server of servers) {
      server.close();

      server.closeAllConnections();
    }

    if (dir) {
      await rm(
        dir,

        {
          recursive: true,

          force: true
        }
      );
    }

    await db?.terminate();
  }
}

/* ==========================================
   DIRECT WORKER EXECUTION
   ========================================== */

if (
  process.argv[1] &&

  pathToFileURL(
    process.argv[1]
  ).href === import.meta.url
) {
  main().catch(error => {
    console.error(
      "Website coordinator stopped",

      error.code || error.name
    );

    process.exitCode = 1;
  });
}
