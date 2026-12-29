import {
  execFileSync
} from "node:child_process";

import {
  setTimeout as sleep
} from "node:timers/promises";

import {
  pathToFileURL
} from "node:url";

import {
  isDeepStrictEqual as equal
} from "node:util";

import {
  hash
} from "../src/lib/previewAccess.mjs";

import {
  loadService
} from "./startWebsite.mjs";

import {
  startDemo
} from "./demoHost.mjs";

import {
  connector
} from "./productConnector.mjs";

import {
  provisionDirectory
} from "./websiteCredentials.mjs";

import {
  runPrivate
} from "./websiteRuntime.mjs";

/* ==========================================
   STOCKAI-PRO
   CONNECTED WEBSITE HOSTING SERVICE
   ========================================== */

const valid = (value) =>
  typeof value === "string" &&
  /^[a-f0-9]{64}$/.test(value);

const endpoint =
  "https://www.stockai-pro.co.za/api/connected/directory";

/* ==========================================
   VERIFY PRODUCTION DIRECTORY CONNECTION
   ========================================== */

async function verifyDirectory(
  config,
  signal
) {
  const response = await fetch(
    endpoint,

    {
      headers: {
        Authorization:
          "Bearer " +
          config.id +
          "." +
          config.secret
      },

      cache:
        "no-store",

      redirect:
        "error",

      signal:
        AbortSignal.any([
          signal,

          AbortSignal.timeout(
            5000
          )
        ])
    }
  );

  if (
    response.status !== 200 ||

    !response.body
  ) {
    await response.body?.cancel();

    throw Error(
      "Directory access unavailable"
    );
  }

  /* ========================================
     LIMIT DIRECTORY RESPONSE SIZE
     ======================================== */

  let size = 0;

  const parts = [];

  for await (
    const part of response.body
  ) {
    size += part.length;

    if (size > 262144) {
      throw Error(
        "Directory response too large"
      );
    }

    parts.push(part);
  }

  const data = JSON.parse(
    Buffer.concat(parts).toString(
      "utf8"
    )
  );

  const pages = config.pages.map(
    ({
      title,
      path
    }) => ({
      title,
      path
    })
  );

  /* ========================================
     VERIFY CUSTOMER PRODUCT AND RELEASE
     ======================================== */

  if (
    data.protocol !== 1 ||

    data.product !== config.id ||

    data.release !== config.release ||

    !equal(
      data.pages,
      pages
    )
  ) {
    throw Error(
      "Directory does not match release"
    );
  }
}

/* ==========================================
   START CONNECTED CUSTOMER WEBSITE
   ========================================== */

export async function hostConnected(
  db,
  id,
  image,
  signal,
  api,
  attach = () => {}
) {
  if (
    !valid(id) ||

    !valid(image)
  ) {
    throw Error(
      "Invalid hosting identity"
    );
  }

  const ref = db.doc(
    "coreWebsiteRuntimes/" + id
  );

  /* ========================================
     VERIFY CURRENT RUNTIME AVAILABILITY
     ======================================== */

  const ready = await db.runTransaction(
    async (tx) => {
      const row = await tx.get(ref);

      if (
        !row.exists ||

        row.get("public") !== false ||

        row.get("plan.target.image") !==
          image
      ) {
        return false;
      }

      const state =
        row.get("state");

      if (state === "queued") {
        return true;
      }

      /* ====================================
         PREVENT DUPLICATE HOSTING SESSIONS
         ==================================== */

      if (
        ![
          "starting",
          "private_running"
        ].includes(state) ||

        !Number.isSafeInteger(
          row.get("leaseUntil")
        ) ||

        row.get("leaseUntil") >
          Date.now()
      ) {
        return false;
      }

      /* ====================================
         RECOVER EXPIRED HOSTING SESSION
         ==================================== */

      tx.update(
        ref,

        {
          state:
            "queued",

          leaseUntil:
            0,

          token:
            null
        }
      );

      return true;
    }
  );

  if (!ready) {
    return false;
  }

  signal.throwIfAborted();

  /* ========================================
     PROVISION OR RECOVER WEBSITE CREDENTIAL
     ======================================== */

  const config =
    await provisionDirectory(
      db,
      id
    );

  /* ========================================
     ESTABLISH PRIVATE ASSISTANT CONNECTION
     ======================================== */

  const ask =
    connector(config);

  const link = db.doc(
    "coreProductLinks/" + config.id
  );

  const keyHash =
    hash(config.secret);

  let detach;

  try {
    /* ======================================
       EXECUTE AUTHORISED WEBSITE RUNTIME
       ====================================== */

    return await runPrivate(
      db,

      id,

      image,

      signal,

      api,

      async (
        pinned,
        snapshot,
        active
      ) => {
        let token;

        /* ==================================
           CONTINUOUS HOSTING AUTHORISATION
           ================================== */

        async function guard() {
          active.throwIfAborted();

          const [
            row,
            product
          ] = await db.getAll(
            ref,
            link
          );

          const current =
            row.get("token");

          if (
            !current ||

            (
              token &&
              token !== current
            ) ||

            (
              !token &&

              row.get("state") !==
                "starting"
            ) ||

            ![
              "starting",
              "private_running"
            ].includes(
              row.get("state")
            ) ||

            !(
              row.get("leaseUntil") >
              Date.now()
            ) ||

            row.get("public") !== false ||

            row.get(
              "plan.target.digest"
            ) !== snapshot.digest ||

            row.get(
              "plan.directory.product"
            ) !== config.id ||

            row.get(
              "plan.directory.release"
            ) !== config.release ||

            row.get(
              "credential.version"
            ) !== product.get("version") ||

            product.get("paused") !==
              false ||

            product.get("keyHash") !==
              keyHash
          ) {
            throw Error(
              "Hosting authorisation changed"
            );
          }

          token = current;

          active.throwIfAborted();
        }

        /* ==================================
           VERIFY AUTHORISED HOSTING REQUEST
           ================================== */

        await guard();

        /* ==================================
           VERIFY LIVE DIRECTORY CONNECTION
           ================================== */

        await verifyDirectory(
          config,
          active
        );

        /* ==================================
           START ISOLATED WEBSITE CONTAINER

           Customer website source receives
           no private hosting credentials.
           ================================== */

        const host = await startDemo(
          pinned,

          snapshot,

          active
        );

        let next =
          Date.now() + 60000;

        try {
          await guard();

          /* ================================
             PROVIDE PRIVATE HOSTING INTERFACE

             The future routing gateway can
             attach to these authorised
             website and assistant functions.
             ================================ */

          detach = await attach({
            id,

            signal:
              active,

            /* ==============================
               AUTHORISED WEBSITE PAGE ACCESS
               ============================== */

            page: async (path) => {
              await guard();

              return host.page(
                path
              );
            },

            /* ==============================
               AUTHORISED ASSISTANT ACCESS
               ============================== */

            assistant: async (message) => {
              await guard();

              return ask(
                message
              );
            }
          });

          /* ================================
             RETURN MONITORED WEBSITE HOST
             ================================ */

          return {
            get closed() {
              return host.closed;
            },

            close: () =>
              host.close(),

            async page(path) {
              /* ============================
                 PERIODIC DIRECTORY CHECK
                 ============================ */

              if (
                Date.now() >= next
              ) {
                await guard();

                await verifyDirectory(
                  config,
                  active
                );

                next =
                  Date.now() + 60000;
              }

              return host.page(
                path
              );
            }
          };
        } catch (error) {
          /* ================================
             REMOVE FAILED WEBSITE HOST
             ================================ */

          host.close();

          throw error;
        }
      }
    );
  } finally {
    /* ======================================
       REMOVE PRIVATE ROUTING CONNECTION
       ====================================== */

    if (
      typeof detach === "function"
    ) {
      await detach();
    }
  }
}

/* ==========================================
   DIRECT CONNECTED HOSTING WORKER STARTUP
   ========================================== */

if (
  process.argv[1] &&

  pathToFileURL(
    process.argv[1]
  ).href === import.meta.url
) {
  const [
    ,
    ,
    image,
    id
  ] = process.argv;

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

  let db;

  try {
    /* ======================================
       VERIFY PRODUCTION HOSTING ENVIRONMENT
       ====================================== */

    if (
      !valid(image) ||

      !valid(id) ||

      process.platform !== "linux" ||

      !process.getuid?.()
    ) {
      throw Error(
        "Invalid worker configuration"
      );
    }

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

    /* ======================================
       VERIFY CONTAINER ISOLATION
       ====================================== */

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

    /* ======================================
       LOAD STOCKAI ENGINE SERVICES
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

    /* ======================================
       VERIFY HOSTING INFRASTRUCTURE
       ====================================== */

    await preflight(
      image,
      stop.signal
    );

    db = database();

    /* ======================================
       CONTROLLED CONNECTED HOSTING CYCLE
       ====================================== */

    while (
      !stop.signal.aborted &&

      await hostConnected(
        db,

        id,

        image,

        stop.signal,

        api
      )
    ) {
      await sleep(
        1000,

        undefined,

        {
          signal:
            stop.signal
        }
      );
    }
  } catch {
    if (!stop.signal.aborted) {
      console.error(
        "Connected website hosting stopped"
      );

      process.exitCode = 1;
    }
  } finally {
    await db?.terminate();
  }
}
