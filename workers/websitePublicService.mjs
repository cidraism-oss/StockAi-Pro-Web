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

/* ==========================================
   STOCKAI-PRO
   PUBLIC WEBSITE ACTIVATION SERVICE
   ========================================== */

const valid = (value) =>
  typeof value === "string" &&
  /^[a-f0-9]{64}$/.test(value);

/* ==========================================
   VERIFY PUBLIC WEBSITE ACTIVATION
   ========================================== */

export async function activation(
  db,
  id,
  api
) {
  const permit =
    await publicationGate(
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

  /* ========================================
     LOAD EXTERNAL ROUTING VERIFICATION
     ======================================== */

  const [
    result,
    transport
  ] = await db.getAll(
    db.doc(
      "coreWebsiteRouteChecks/" + id
    ),

    db.doc(
      "coreWebsiteHttps/" + id
    )
  );

  const r =
    result.data();

  const h =
    transport.data();

  const now =
    Date.now();

  /* ========================================
     VERIFY ROUTING AND HTTPS EVIDENCE
     ======================================== */

  if (
    r?.state !== "route_verified" ||

    !equal(
      r.binding,
      binding
    ) ||

    h?.state !== "transport_ready" ||

    h.started !==
      binding.httpsStarted ||

    h.session !==
      binding.session ||

    !equal(
      h.target,
      binding.target
    ) ||

    !Number.isSafeInteger(
      r.checkedAt
    ) ||

    r.checkedAt < h.checkedAt ||

    r.checkedAt > now ||

    !Number.isSafeInteger(
      r.validUntil
    ) ||

    !Number.isSafeInteger(
      h.validUntil
    ) ||

    !Array.isArray(
      r.checks
    ) ||

    !Array.isArray(
      h.checks
    ) ||

    !r.checks.length ||

    r.checks.length !==
      h.checks.length ||

    r.checks.some(
      (check, index) =>
        !valid(check?.digest) ||

        check.ip !==
          h.checks[index].ip ||

        check.fingerprint !==
          h.checks[index].fingerprint
    )
  ) {
    return null;
  }

  /* ========================================
     APPLY SHORTEST AUTHORISATION LIFETIME
     ======================================== */

  const until =
    Math.min(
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
   FORWARD AUTHORISED WEBSITE REQUEST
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

      /* ====================================
         FORWARD CUSTOMER ASSISTANT MESSAGE
         ==================================== */

      if (body) {
        headers["content-type"] =
          "application/json";

        headers["content-length"] =
          body.length;

        headers.origin =
          "https://" + host;
      }

      /* ====================================
         CONNECT TO PRIVATE WEBSITE GATEWAY
         ==================================== */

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
            AbortSignal.timeout(
              12000
            )
        },

        async (response) => {
          try {
            let bytes = 0;

            const parts = [];

            /* ==============================
               LIMIT WEBSITE RESPONSE SIZE
               ============================== */

            for await (
              const part of response
            ) {
              bytes += part.length;

              if (
                bytes > 4194304
              ) {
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
   CREATE PUBLIC WEBSITE DELIVERY SERVICE
   ========================================== */

export function publicService(
  db,
  api,
  socketPath,
  ids
) {
  const sites = new Map();

  const verifier =
    routeVerifier(
      db,
      api,
      socketPath
    );

  /* ========================================
     TRACK ACTIVE VERIFICATION REQUESTS
     ======================================== */

  const renewing =
    new Map();

  function refresh(id) {
    if (!renewing.has(id)) {
      const task = renew(id)
        .finally(
          () =>
            renewing.delete(id)
        );

      renewing.set(
        id,
        task
      );
    }

    return renewing.get(id);
  }

  /* ========================================
     RENEW WEBSITE PUBLICATION AUTHORISATION
     ======================================== */

  async function renew(id) {
    if (!ids.includes(id)) {
      throw Error(
        "Unknown review"
      );
    }

    try {
      /* ====================================
         EXECUTE EXTERNAL WEBSITE VERIFICATION
         ==================================== */

      if (
        await verifier.verify(id) ===
          "route_verified"
      ) {
        const grant =
          await activation(
            db,
            id,
            api
          );

        if (
          grant &&

          grant.binding.target.reviewId ===
            id
        ) {
          const host =
            grant.binding.target.host;

          /* =================================
             REMOVE PREVIOUS DOMAIN MAPPINGS
             ================================= */

          for (
            const [
              name,
              site
            ] of sites
          ) {
            if (
              site.id === id &&

              name !== host
            ) {
              sites.delete(name);
            }
          }

          /* =================================
             ACTIVATE VERIFIED WEBSITE
             ================================= */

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
       REMOVE UNAUTHORISED WEBSITE MAPPINGS
       ====================================== */

    for (
      const [
        name,
        site
      ] of sites
    ) {
      if (site.id === id) {
        sites.delete(name);
      }
    }

    return false;
  }

  /* ========================================
     PUBLIC WEBSITE REQUEST SERVER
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
         WEBSITE RESPONSE PROTECTION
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

      const fail = (code) => {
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
      };

      try {
        /* ==================================
           VALIDATE REQUESTED WEBSITE HOST
           ================================== */

        if (
          req.headersDistinct.host?.length !==
            1 ||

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

        /* ==================================
           RESTRICT WEBSITE REQUEST METHODS
           ================================== */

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
          !/^\/(?!\/)/.test(
            req.url
          ) ||

          req.url.length > 2048
        ) {
          return fail(400);
        }

        /* ==================================
           IDENTIFY CURRENT WEBSITE
           ================================== */

        const site =
          sites.get(host);

        if (
          !site ||

          site.until <= Date.now()
        ) {
          return fail(404);
        }

        let body;

        /* ==================================
           VALIDATE ASSISTANT REQUEST
           ================================== */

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
              .trim() !==
                "application/json"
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

        /* ==================================
           VERIFY ACTIVE PUBLICATION LEASE
           ================================== */

        if (
          site.until <= Date.now()
        ) {
          return fail(503);
        }

        /* ==================================
           RETRIEVE AUTHORISED WEBSITE CONTENT
           ================================== */

        const page =
          await forward(
            socketPath,

            host,

            req,

            body
          );

        /* ==================================
           HANDLE AUTHORISATION RENEWAL
           ================================== */

        if (
          req.method !== "HEAD" &&

          renewing.has(site.id)
        ) {
          await renewing.get(
            site.id
          );
        }

        /* ==================================
           RECHECK WEBSITE PUBLICATION ACCESS
           ================================== */

        const grant =
          await activation(
            db,

            site.id,

            api
          );

        const latest =
          sites.get(host);

        if (
          !latest ||

          latest.until <= Date.now() ||

          !grant ||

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
           AUTHORISED WORKSPACE REDIRECTION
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
           HANDLE WEBSITE RESPONSE ERRORS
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

        /* ==================================
           FORWARD APPROVED RESPONSE HEADERS
           ================================== */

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

        /* ==================================
           DELIVER CUSTOMER WEBSITE
           ================================== */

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
   DIRECT PUBLIC WEBSITE SERVICE STARTUP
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
    /* ======================================
       VERIFY SERVICE CONFIGURATION
       ====================================== */

    if (
      !socketPath?.startsWith("/") ||

      !socketPath.endsWith(
        "/gateway.sock"
      ) ||

      !ids.length ||

      !ids.every(valid) ||

      new Set(ids).size !== ids.length
    ) {
      throw Error(
        "Invalid service configuration"
      );
    }

    /* ======================================
       LOAD STOCKAI ENGINE SERVICES
       ====================================== */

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

    /* ======================================
       CREATE WEBSITE DELIVERY SERVICE
       ====================================== */

    service =
      publicService(
        db,

        api,

        socketPath,

        ids
      );

    /* ======================================
       START VERIFICATION AND DELIVERY PORTS
       ====================================== */

    for (
      const [
        server,
        port
      ] of [
        [
          service.probes,
          8787
        ],

        [
          service.server,
          8788
        ]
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
       CONTINUOUS WEBSITE AUTHORISATION
       ====================================== */

    await Promise.all(
      ids.map(
        async (id) => {
          while (
            !stop.signal.aborted
          ) {
            const ready =
              await service.refresh(
                id
              );

            await sleep(
              ready
                ? 15000
                : 5000,

              undefined,

              {
                signal:
                  stop.signal
              }
            ).catch(
              () => {}
            );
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
    /* ======================================
       CONTROLLED HOSTING SERVICE SHUTDOWN
       ====================================== */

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
