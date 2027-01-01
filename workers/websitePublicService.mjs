import {
  billingAllows,
  canServe
} from "./renewalAccess.mjs";

import {
  createServer,
  request
} from "node:http";

import {
  once
} from "node:events";

import {
  pathToFileURL
} from "node:url";

import {
  isDeepStrictEqual as equal
} from "node:util";

import {
  setTimeout as sleep
} from "node:timers/promises";

import {
  hash
} from "../src/lib/previewAccess.mjs";

import {
  loadService
} from "./startWebsite.mjs";

import {
  publicationGate
} from "./websitePublication.mjs";

import {
  routeVerifier
} from "./websiteRouteCheck.mjs";

const valid = x =>
  typeof x === "string" &&
  /^[a-f0-9]{64}$/.test(x);

/* ==========================================
   WEBSITE PUBLICATION AUTHORISATION
   ========================================== */

export async function activation(
  db,
  id,
  api
) {
  const permit = await publicationGate(
    db,
    id,
    api
  );

  if (!permit) {
    return null;
  }

  const {
    validUntil,
    ...binding
  } = permit;

  const [
    result,
    transport,
    cfg,
    plan
  ] = await db.getAll(
    db.doc(
      "coreWebsiteRouteChecks/" + id
    ),

    db.doc(
      "coreWebsiteHttps/" + id
    ),

    db.doc(
      "settings/coreEngines"
    ),

    db.doc(
      "coreWebsiteRenewals/" + id
    )
  );

  const r = result.data();

  const h = transport.data();

  const now = Date.now();

  /* ========================================
     VALIDATE SUBSCRIPTION AND ROUTING
     ======================================== */

  if (
    !canServe(
      cfg.data(),
      plan.data(),
      binding
    ) ||

    r?.state !== "route_verified" ||

    !equal(
      r.binding,
      binding
    ) ||

    h?.state !== "transport_ready" ||

    h.started !== binding.httpsStarted ||

    h.session !== binding.session ||

    !equal(
      h.target,
      binding.target
    ) ||

    !Number.isSafeInteger(r.checkedAt) ||

    r.checkedAt < h.checkedAt ||

    r.checkedAt > now ||

    !Number.isSafeInteger(r.validUntil) ||

    !Number.isSafeInteger(h.validUntil) ||

    !Array.isArray(r.checks) ||

    !Array.isArray(h.checks) ||

    !r.checks.length ||

    r.checks.length !== h.checks.length ||

    r.checks.some(
      (c, i) =>
        !valid(c?.digest) ||

        c.ip !== h.checks[i].ip ||

        c.fingerprint !==
          h.checks[i].fingerprint
    )
  ) {
    return null;
  }

  const until = Math.min(
    validUntil,

    r.validUntil,

    h.validUntil
  );

  return until > now
    ? {
        binding,
        until
      }
    : null;
}

/* ==========================================
   PRIVATE GATEWAY COMMUNICATION
   ========================================== */

function forward(
  socketPath,
  host,
  req,
  body
) {
  return new Promise(
    (resolve, reject) => {
      const headers = {
        host,

        connection:
          "close"
      };

      if (body) {
        headers["content-type"] =
          "application/json";

        headers["content-length"] =
          body.length;

        headers.origin =
          "https://" + host;
      }

      const call = request(
        {
          socketPath,

          headers,

          method:
            req.method,

          path:
            req.url,

          agent:
            false,

          signal:
            AbortSignal.timeout(12000)
        },

        async response => {
          try {
            let bytes = 0;

            const parts = [];

            for await (
              const part of response
            ) {
              bytes += part.length;

              if (bytes > 4194304) {
                throw Error(
                  "Response too large"
                );
              }

              parts.push(part);
            }

            if (!response.complete) {
              throw Error(
                "Incomplete response"
              );
            }

            resolve({
              status:
                response.statusCode,

              headers:
                response.headers,

              body:
                Buffer.concat(parts)
            });
          } catch (error) {
            reject(error);
          }
        }
      );

      call.once(
        "error",
        reject
      );

      call.end(body);
    }
  );
}

/* ==========================================
   STOCKAI-PRO PUBLIC WEBSITE SERVICE
   ========================================== */

export function publicService(
  db,
  api,
  socketPath,
  ids
) {
  const sites = new Map();

  const verifier = routeVerifier(
    db,
    api,
    socketPath
  );

  /* ========================================
     GROUP SIMULTANEOUS RESPONSE CHECKS
     ======================================== */

  const pending = new Map();

  function checkResponse(id) {
    if (!pending.has(id)) {
      const task = sleep(5).then(
        () => {
          pending.delete(id);

          if (!ids.includes(id)) {
            return null;
          }

          return activation(
            db,
            id,
            api
          );
        }
      );

      pending.set(
        id,
        task
      );
    }

    return pending.get(id);
  }

  /* ========================================
     WEBSITE REGISTRATION REFRESH
     ======================================== */

  const renewing = new Map();

  function refresh(id) {
    if (!renewing.has(id)) {
      const task = renew(id)
        .finally(
          () => renewing.delete(id)
        );

      renewing.set(
        id,
        task
      );
    }

    return renewing.get(id);
  }

  /* ========================================
     VERIFY AND REFRESH ACTIVE WEBSITES
     ======================================== */

  async function renew(id) {
    if (!ids.includes(id)) {
      throw Error(
        "Unknown review"
      );
    }

    try {
      if (
        await verifier.verify(id) ===
          "route_verified"
      ) {
        const grant = await activation(
          db,
          id,
          api
        );

        if (
          grant &&

          ids.includes(id) &&

          grant.binding.target.reviewId === id
        ) {
          const host =
            grant.binding.target.host;

          /* Remove outdated host mappings. */

          for (
            const [name, site] of sites
          ) {
            if (
              site.id === id &&
              name !== host
            ) {
              sites.delete(name);
            }
          }

          sites.set(
            host,

            {
              id,

              ...grant
            }
          );

          return true;
        }
      }
    } catch {
      console.error(
        "Website verification unavailable",

        id
      );
    }

    /* ======================================
       REMOVE UNAUTHORISED PUBLIC MAPPINGS
       ====================================== */

    for (
      const [name, site] of sites
    ) {
      if (site.id === id) {
        sites.delete(name);
      }
    }

    return false;
  }

  /* ========================================
     PUBLIC WEBSITE REQUEST HANDLER
     ======================================== */

  const server = createServer(
    {
      requestTimeout:
        10000,

      headersTimeout:
        5000
    },

    async (req, res) => {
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

      function fail(code) {
        if (
          !res.destroyed &&
          !res.headersSent
        ) {
          res.writeHead(
            code,

            {
              Connection:
                "close",

              "X-Robots-Tag":
                "noindex"
            }
          );

          res.end();
        }
      }

      try {
        /* ==================================
           VALIDATE PUBLIC WEBSITE REQUEST
           ================================== */

        if (
          req.headersDistinct.host?.length !== 1 ||

          req.headers["x-stockai-probe"] !==
            undefined
        ) {
          return fail(400);
        }

        const host = req.headers.host
          .toLowerCase()
          .replace(/:443$/, "");

        const post =
          req.method === "POST" &&
          req.url === "/api/assistant";

        if (
          !post &&

          ![
            "GET",
            "HEAD"
          ].includes(req.method)
        ) {
          return fail(405);
        }

        if (
          !/^\/(?!\/)/.test(req.url) ||

          req.url.length > 2048
        ) {
          return fail(400);
        }

        /* ==================================
           FIND VERIFIED WEBSITE
           ================================== */

        const site =
          sites.get(host);

        if (!site) {
          return fail(404);
        }

        if (
          !ids.includes(site.id) ||

          site.until <= Date.now()
        ) {
          sites.delete(host);

          return fail(404);
        }

        /* ==================================
           VALIDATE WEBSITE ASSISTANT REQUEST
           ================================== */

        let body;

        if (post) {
          if (
            req.headers.origin &&

            req.headers.origin !==
              "https://" + host
          ) {
            return fail(403);
          }

          if (
            req.headers["content-type"]
              ?.split(";")[0]
              .trim() !== "application/json"
          ) {
            return fail(415);
          }

          const parts = [];

          let size = 0;

          for await (
            const part of req
          ) {
            size += part.length;

            if (size > 8192) {
              return fail(413);
            }

            parts.push(part);
          }

          body =
            Buffer.concat(parts);
        }

        if (
          !ids.includes(site.id) ||

          site.until <= Date.now()
        ) {
          return fail(503);
        }

        /* ==================================
           CHECK BILLING BEFORE FORWARDING
           ================================== */

        if (
          !await billingAllows(
            db,
            site.binding
          ) ||

          !equal(
            sites.get(host)?.binding,
            site.binding
          ) ||

          site.until <= Date.now()
        ) {
          return fail(503);
        }

        /* ==================================
           FORWARD TO PRIVATE WEBSITE GATEWAY
           ================================== */

        const page = await forward(
          socketPath,

          host,

          req,

          body
        );

        if (
          req.method !== "HEAD" &&

          renewing.has(site.id)
        ) {
          await renewing.get(site.id);
        }

        /* ==================================
           FINAL RESPONSE AUTHORISATION
           ================================== */

        const grant =
          post ||
          req.url.startsWith("/api/")

            ? await activation(
                db,
                site.id,
                api
              )

            : await checkResponse(
                site.id
              );

        const latest =
          sites.get(host);

        if (
          !latest ||

          latest.id !== site.id ||

          !ids.includes(site.id) ||

          latest.until <= Date.now() ||

          !grant ||

          grant.until <= Date.now() ||

          !equal(
            grant.binding,
            latest.binding
          ) ||

          !equal(
            {
              ...site.binding,

              httpsStarted:
                grant.binding.httpsStarted
            },

            grant.binding
          )
        ) {
          return fail(
            req.method === "HEAD"
              ? 404
              : 503
          );
        }

        /* ==================================
           CONNECTED WEBSITE WORKSPACE
           ================================== */

        if (
          page.status === 303 &&

          req.method === "GET" &&

          req.url ===
            "/api/assistant?workspace=1"
        ) {
          const location =
            "https://www.stockai-pro.co.za/connected/" +

            hash(
              "website-demo-v1:" +
              site.binding.target.job
            );

          if (
            page.headers.location !==
              location
          ) {
            return fail(502);
          }

          res.writeHead(
            303,

            {
              Location:
                location
            }
          );

          return res.end();
        }

        /* ==================================
           WEBSITE RESPONSE DELIVERY
           ================================== */

        if (page.status !== 200) {
          return fail(
            [
              400,
              403,
              404,
              405,
              413,
              415,
              429,
              503
            ].includes(page.status)

              ? page.status

              : 502
          );
        }

        for (
          const name of [
            "content-type",
            "content-length",
            "content-security-policy"
          ]
        ) {
          if (page.headers[name]) {
            res.setHeader(
              name,
              page.headers[name]
            );
          }
        }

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

    probes:
      verifier.server,

    refresh
  };
}

/* ==========================================
   DIRECT PUBLIC WEBSITE SERVICE EXECUTION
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
    socketPath,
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

  let service;

  try {
    if (
      !socketPath?.startsWith("/") ||

      !socketPath.endsWith("/gateway.sock") ||

      !ids.length ||

      !ids.every(valid) ||

      new Set(ids).size !== ids.length
    ) {
      throw Error(
        "Invalid service configuration"
      );
    }

    await loadService();

    const api = await import(
      "../src/lib/productionAccess.ts"
    );

    const {
      database
    } = await import(
      "../src/lib/store.ts"
    );

    db = database();

    service = publicService(
      db,
      api,
      socketPath,
      ids
    );

    /* ======================================
       START WEBSITE NETWORK SERVICES
       ====================================== */

    for (
      const [server, port] of [
        [service.probes, 8787],

        [service.server, 8788]
      ]
    ) {
      server.listen(
        port,
        "127.0.0.1"
      );

      await once(
        server,
        "listening"
      );
    }

    /* ======================================
       CONTINUOUS WEBSITE VERIFICATION
       ====================================== */

    await Promise.all(
      ids.map(
        async id => {
          while (!stop.signal.aborted) {
            const ready =
              await service.refresh(id);

            await sleep(
              ready
                ? 15000
                : 5000,

              undefined,

              {
                signal:
                  stop.signal
              }
            ).catch(() => {});
          }
        }
      )
    );
  } catch {
    console.error(
      "Website public service unavailable"
    );

    process.exitCode = 1;
  } finally {
    stop.abort();

    for (
      const server of [
        service?.server,

        service?.probes
      ]
    ) {
      server?.close();

      server?.closeAllConnections();
    }

    await db?.terminate();
  }
}
