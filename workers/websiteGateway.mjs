import {
  createServer
} from "node:http";

import {
  execFileSync
} from "node:child_process";

import {
  once
} from "node:events";

import {
  pathToFileURL
} from "node:url";

import {
  setTimeout as sleep
} from "node:timers/promises";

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
  loadService
} from "./startWebsite.mjs";

import {
  hostConnected
} from "./websiteHostingService.mjs";

import {
  hash
} from "../src/lib/previewAccess.mjs";

/* ==========================================
   STOCKAI-PRO
   MULTI-CUSTOMER WEBSITE ROUTING GATEWAY
   ========================================== */

const valid = (value) =>
  typeof value === "string" &&
  /^[a-f0-9]{64}$/.test(value);

/* ==========================================
   AUTHORISED WEBSITE CONTENT TYPES
   ========================================== */

const types = new Set([
  "text/html",

  "text/css",

  "text/javascript",

  "application/javascript",

  "image/png",

  "image/jpeg",

  "image/webp",

  "image/gif",

  "image/x-icon",

  "font/woff2"
]);

/* ==========================================
   VALIDATE CUSTOMER ASSISTANT MESSAGES
   ========================================== */

async function message(req) {
  if (
    req.headers["content-type"]
      ?.split(";")[0]
      .trim() !== "application/json"
  ) {
    return null;
  }

  const parts = [];

  let bytes = 0;

  for await (
    const part of req
  ) {
    bytes += part.length;

    if (bytes > 8192) {
      return null;
    }

    parts.push(part);
  }

  const text = JSON.parse(
    Buffer.concat(parts).toString(
      "utf8"
    )
  )?.message;

  return (
    typeof text === "string" &&

    text.trim() &&

    text.length <= 1000
  )
    ? text
    : null;
}

/* ==========================================
   CREATE WEBSITE ROUTING GATEWAY
   ========================================== */

export function gateway(db) {
  const sites = new Map();

  /* ========================================
     ATTACH AUTHORISED CUSTOMER WEBSITE
     ======================================== */

  async function attach(site) {
    if (!valid(site.id)) {
      throw Error(
        "Invalid runtime"
      );
    }

    const ref = db.doc(
      "coreWebsiteRuntimes/" + site.id
    );

    const row = await ref.get();

    const target =
      row.get("plan.target");

    const token =
      row.get("token");

    const host =
      target?.host;

    /* ======================================
       VERIFY WEBSITE ATTACHMENT
       ====================================== */

    if (
      !token ||

      target?.reviewId !== site.id ||

      !/^brief-[a-f0-9]{64}$/.test(
        target.job
      ) ||

      typeof host !== "string" ||

      !/^[a-z0-9.-]{1,240}$/.test(
        host
      ) ||

      row.get("state") !==
        "starting" ||

      row.get("public") !== false ||

      row.get("leaseUntil") <=
        Date.now() ||

      sites.has(host)
    ) {
      throw Error(
        "Website attachment refused"
      );
    }

    site.signal.throwIfAborted();

    /* ======================================
       REGISTER PRIVATE WEBSITE CONNECTION
       ====================================== */

    const entry = {
      site,

      ref,

      token,

      target,

      start:
        Date.now(),

      hits:
        0
    };

    sites.set(
      host,
      entry
    );

    /* ======================================
       AUTOMATIC WEBSITE DISCONNECTION
       ====================================== */

    const detach = () => {
      if (sites.get(host) === entry) {
        sites.delete(host);
      }

      site.signal.removeEventListener(
        "abort",
        detach
      );
    };

    site.signal.addEventListener(
      "abort",

      detach,

      {
        once: true
      }
    );

    return detach;
  }

  /* ========================================
     VERIFY ACTIVE WEBSITE AUTHORISATION
     ======================================== */

  async function authorised(entry) {
    const {
      site,
      ref,
      token,
      target: t
    } = entry;

    const [
      runtime,
      route,
      claim
    ] = await db.getAll(
      ref,

      db.doc(
        "coreWebsiteRoutes/" + t.host
      ),

      db.doc(
        "coreWebsiteHostnames/" + t.host
      )
    );

    return (
      sites.get(t.host) === entry &&

      !site.signal.aborted &&

      runtime.get("token") === token &&

      runtime.get("leaseUntil") >
        Date.now() &&

      runtime.get("state") ===
        "private_running" &&

      runtime.get("public") === false &&

      route.get("public") === false &&

      route.get("state") ===
        "awaiting_runtime" &&

      route.get("runtimePath") ===
        ref.path &&

      claim.get("state") ===
        "verified" &&

      [
        "reviewId",
        "host",
        "job",
        "project",
        "owner",
        "kind",
        "verifiedAt",
        "method"
      ].every(
        (field) =>
          t[field] != null &&

          claim.get(field) ===
            t[field] &&

          route.get(
            "target." + field
          ) === t[field] &&

          runtime.get(
            "plan.target." + field
          ) === t[field]
      ) &&

      valid(t.digest) &&

      route.get("target.digest") ===
        t.digest &&

      runtime.get(
        "plan.target.digest"
      ) === t.digest
    );
  }

  /* ========================================
     CREATE PRIVATE WEBSITE SERVER
     ======================================== */

  const server = createServer(
    {
      requestTimeout:
        10000,

      headersTimeout:
        5000
    },

    async (req, res) => {
      /* ====================================
         CONTROLLED ERROR RESPONSE
         ==================================== */

      const fail = (code) => {
        if (
          res.destroyed ||
          res.writableEnded
        ) {
          return;
        }

        res.writeHead(
          code,

          {
            Connection:
              "close"
          }
        );

        res.end();
      };

      /* ====================================
         PRIVATE WEBSITE RESPONSE HEADERS
         ==================================== */

      res.setHeader(
        "Cache-Control",

        "private, no-store"
      );

      res.setHeader(
        "X-Content-Type-Options",

        "nosniff"
      );

      res.setHeader(
        "Referrer-Policy",

        "no-referrer"
      );

      res.setHeader(
        "X-Robots-Tag",

        "noindex, nofollow"
      );

      res.setHeader(
        "Content-Security-Policy",

        "default-src 'self'; " +
        "script-src 'self' 'unsafe-inline'; " +
        "style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' data:; " +
        "frame-ancestors 'none'; " +
        "object-src 'none'; " +
        "base-uri 'none'; " +
        "form-action 'none'; " +
        "worker-src 'none'"
      );

      try {
        /* ==================================
           IDENTIFY REQUESTED WEBSITE
           ================================== */

        if (
          req.headersDistinct.host?.length !== 1
        ) {
          return fail(400);
        }

        const host = req.headers.host
          .toLowerCase()
          .replace(/:443$/, "");

        const entry =
          sites.get(host);

        if (!entry) {
          return fail(404);
        }

        /* ==================================
           VALIDATE WEBSITE PAGE REQUEST
           ================================== */

        const path =
          req.url;

        if (
          path.length > 2048 ||

          !/^\/(?!\/)[a-zA-Z0-9_./-]*(?:\?[^#\s]*)?$/.test(
            path
          ) ||

          path
            .split("?")[0]
            .split("/")
            .some(
              (part) =>
                part === "." ||
                part === ".."
            )
        ) {
          return fail(400);
        }

        /* ==================================
           IDENTIFY ASSISTANT REQUESTS
           ================================== */

        const post =
          req.method === "POST" &&

          path === "/api/assistant";

        const workspace =
          req.method === "GET" &&

          path ===
            "/api/assistant?workspace=1";

        /* ==================================
           RESTRICT WEBSITE REQUEST METHODS
           ================================== */

        if (!post && !workspace) {
          if (
            ![
              "GET",
              "HEAD"
            ].includes(req.method)
          ) {
            return fail(405);
          }

          if (
            /^\/api(?:[/?]|$)/i.test(
              path
            )
          ) {
            return fail(404);
          }
        }

        let text;

        /* ==================================
           PROCESS CUSTOMER ASSISTANT INPUT
           ================================== */

        if (post) {
          if (
            req.headers.origin &&

            req.headers.origin !==
              "https://" + host
          ) {
            return fail(403);
          }

          /* ================================
             ASSISTANT REQUEST RATE CONTROL
             ================================ */

          if (
            Date.now() -
            entry.start >= 60000
          ) {
            entry.start =
              Date.now();

            entry.hits = 0;
          }

          if (++entry.hits > 120) {
            return fail(429);
          }

          try {
            text = await message(req);
          } catch {
            return fail(400);
          }

          if (!text) {
            return fail(400);
          }
        }

        /* ==================================
           VERIFY AUTHORISED WEBSITE ACCESS
           ================================== */

        if (
          !await authorised(entry)
        ) {
          return fail(503);
        }

        /* ==================================
           REDIRECT TO STOCKAI WORKSPACE
           ================================== */

        if (workspace) {
          res.writeHead(
            303,

            {
              Location:
                "https://www.stockai-pro.co.za/connected/" +

                hash(
                  "website-demo-v1:" +
                  entry.target.job
                )
            }
          );

          return res.end();
        }

        /* ==================================
           ROUTE WEBSITE ASSISTANT REQUESTS
           ================================== */

        if (post) {
          const result =
            await entry.site.assistant(
              text
            );

          /* RECHECK WEBSITE OWNERSHIP */

          if (
            !await authorised(entry)
          ) {
            return fail(503);
          }

          const {
            links,
            reply,
            kind,
            connected
          } = result;

          res.setHeader(
            "Content-Type",

            "application/json"
          );

          return res.end(
            JSON.stringify({
              links,
              reply,
              kind,
              connected
            })
          );
        }

        /* ==================================
           RETRIEVE CUSTOMER WEBSITE PAGE
           ================================== */

        const page =
          await entry.site.page(
            path
          );

        /* ==================================
           RECHECK WEBSITE AUTHORISATION

           Prevent returning website content
           following a change in ownership,
           runtime access or deployment state.
           ================================== */

        if (
          !await authorised(entry)
        ) {
          return fail(503);
        }

        if (page.status !== 200) {
          return fail(
            page.status === 404
              ? 404
              : 400
          );
        }

        /* ==================================
           VALIDATE WEBSITE RESPONSE
           ================================== */

        if (
          !types.has(page.type) ||

          !Buffer.isBuffer(
            page.body
          ) ||

          page.body.length >
            4194304
        ) {
          return fail(502);
        }

        /* ==================================
           RETURN CUSTOMER WEBSITE CONTENT
           ================================== */

        res.setHeader(
          "Content-Type",

          page.type
        );

        res.setHeader(
          "Content-Length",

          page.body.length
        );

        res.end(
          req.method === "HEAD"
            ? undefined
            : page.body
        );
      } catch {
        fail(503);
      }
    }
  );

  server.maxConnections = 64;

  return {
    server,
    attach
  };
}

/* ==========================================
   DIRECT WEBSITE GATEWAY STARTUP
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
    ...ids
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

  let dir;

  let server;

  try {
    /* ======================================
       VERIFY HOSTING CONFIGURATION
       ====================================== */

    if (
      !valid(image) ||

      !ids.length ||

      !ids.every(valid) ||

      new Set(ids).size !==
        ids.length ||

      process.platform !==
        "linux" ||

      !process.getuid?.()
    ) {
      throw Error(
        "Invalid gateway configuration"
      );
    }

    /* ======================================
       VERIFY ISOLATED CONTAINER ENVIRONMENT
       ====================================== */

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

    await preflight(
      image,
      stop.signal
    );

    db = database();

    /* ======================================
       CREATE PRIVATE WEBSITE GATEWAY
       ====================================== */

    const service =
      gateway(db);

    server =
      service.server;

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

    server.listen(
      socket
    );

    await once(
      server,

      "listening"
    );

    console.info(
      "Private website gateway",

      socket
    );

    /* ======================================
       CONNECT CUSTOMER WEBSITE RUNTIMES

       Each customer website operates through
       its own authorised runtime session.
       ====================================== */

    const results =
      await Promise.allSettled(
        ids.map(
          async (id) => {
            while (
              !stop.signal.aborted &&

              await hostConnected(
                db,

                id,

                image,

                stop.signal,

                api,

                service.attach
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
          }
        )
      );

    if (
      !stop.signal.aborted &&

      results.some(
        (result) =>
          result.status === "rejected"
      )
    ) {
      process.exitCode = 1;
    }
  } catch {
    if (!stop.signal.aborted) {
      console.error(
        "Private gateway unavailable"
      );

      process.exitCode = 1;
    }
  } finally {
    /* ======================================
       CONTROLLED GATEWAY SHUTDOWN
       ====================================== */

    stop.abort();

    server?.close();

    server?.closeAllConnections();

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
