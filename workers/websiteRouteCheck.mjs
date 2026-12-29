import {
  createServer,
  request as local
} from "node:http";

import {
  request as https
} from "node:https";

import {
  randomBytes
} from "node:crypto";

import {
  once
} from "node:events";

import {
  isIP
} from "node:net";

import {
  isDeepStrictEqual as equal
} from "node:util";

import {
  pathToFileURL
} from "node:url";

import {
  hash
} from "../src/lib/previewAccess.mjs";

import {
  loadService
} from "./startWebsite.mjs";

import {
  checkHttps
} from "./websiteHttps.mjs";

import {
  publicationGate
} from "./websitePublication.mjs";

/* ==========================================
   STOCKAI-PRO
   EXTERNAL WEBSITE ROUTING VERIFICATION
   ========================================== */

const random = () =>
  randomBytes(32).toString("hex");

const header =
  "x-stockai-probe";

/* ==========================================
   RETRIEVE AND VALIDATE WEBSITE HOMEPAGE
   ========================================== */

function readPage(
  send,
  options,
  edge
) {
  return new Promise(
    (resolve, reject) => {
      const req = send(
        {
          ...options,

          method:
            "GET",

          path:
            "/",

          agent:
            false,

          signal:
            AbortSignal.timeout(
              edge
                ? 15000
                : 11000
            )
        },

        async (res) => {
          try {
            /* ==============================
               VERIFY EXTERNAL CERTIFICATE
               ============================== */

            if (edge) {
              const cert =
                res.socket
                  .getPeerX509Certificate();

              if (
                !res.socket.authorized ||

                cert.fingerprint256 !==
                  edge.fingerprint ||

                !cert.checkHost(
                  options.servername,

                  {
                    subject:
                      "never"
                  }
                )
              ) {
                throw Error(
                  "Certificate changed"
                );
              }
            }

            /* ==============================
               VERIFY HOMEPAGE RESPONSE
               ============================== */

            if (
              res.statusCode !== 200 ||

              res.headers["content-type"]
                ?.split(";")[0]
                .trim() !== "text/html" ||

              (
                res.headers[
                  "content-encoding"
                ] ?? "identity"
              ) !== "identity"
            ) {
              throw Error(
                "Homepage unavailable"
              );
            }

            let size = 0;

            const chunks = [];

            /* ==============================
               LIMIT WEBSITE RESPONSE SIZE
               ============================== */

            for await (
              const chunk of res
            ) {
              size += chunk.length;

              if (size > 4194304) {
                throw Error(
                  "Homepage too large"
                );
              }

              chunks.push(chunk);
            }

            const body =
              Buffer.concat(chunks);

            /* ==============================
               VERIFY COMPLETE HTML DOCUMENT
               ============================== */

            if (
              !res.complete ||

              !/<html[\s>]/i.test(
                body.toString("utf8")
              )
            ) {
              throw Error(
                "Incomplete homepage"
              );
            }

            resolve({
              body,

              proof:
                res.headers[
                  "x-stockai-proof"
                ]
            });
          } catch (error) {
            reject(error);
          } finally {
            res.destroy();
          }
        }
      );

      req.once(
        "error",
        reject
      );

      req.end();
    }
  );
}

/* ==========================================
   CREATE PRIVATE ROUTING VERIFICATION SERVICE
   ========================================== */

export function routeVerifier(
  db,
  api,
  socketPath
) {
  const pending = new Map();

  const server = createServer(
    {
      headersTimeout:
        5000,

      requestTimeout:
        10000
    },

    async (req, res) => {
      /* ====================================
         PREVENT VERIFICATION RESPONSE CACHING
         ==================================== */

      res.setHeader(
        "Cache-Control",

        "private, no-store, no-transform"
      );

      res.setHeader(
        "X-Robots-Tag",

        "noindex, nofollow"
      );

      res.setHeader(
        "Content-Security-Policy",

        "default-src 'none'; frame-ancestors 'none'"
      );

      const token =
        req.headers[header];

      const item =
        pending.get(token);

      /* ====================================
         VERIFY ONE-TIME ROUTING REQUEST
         ==================================== */

      if (
        !item ||

        req.method !== "GET" ||

        req.url !== "/" ||

        req.headersDistinct.host?.length !== 1 ||

        req.headers.host !== item.host ||

        item.until <= Date.now()
      ) {
        res.writeHead(404);

        return res.end();
      }

      /* ====================================
         PREVENT REUSE OF VERIFICATION TOKEN
         ==================================== */

      pending.delete(token);

      try {
        /* ==================================
           RETRIEVE AUTHORISED CUSTOMER PAGE
           ================================== */

        const {
          body
        } = await readPage(
          local,

          {
            socketPath,

            headers: {
              Host:
                item.host,

              Connection:
                "close"
            }
          }
        );

        if (
          item.until <= Date.now() ||

          res.destroyed
        ) {
          throw Error(
            "Expired"
          );
        }

        /* ==================================
           CREATE WEBSITE RESPONSE EVIDENCE
           ================================== */

        item.digest =
          hash(body);

        item.proof =
          random();

        res.writeHead(
          200,

          {
            "Content-Type":
              "text/html",

            "Content-Length":
              body.length,

            "X-StockAI-Proof":
              item.proof
          }
        );

        res.end(body);
      } catch {
        if (!res.headersSent) {
          res.writeHead(503);
        }

        res.end();
      }
    }
  );

  server.maxConnections = 32;

  /* ========================================
     VERIFY EXTERNAL WEBSITE ROUTING
     ======================================== */

  async function verify(id) {
    if (
      !/^[a-f0-9]{64}$/.test(id)
    ) {
      throw Error(
        "Invalid review"
      );
    }

    /* ======================================
       REFRESH HTTPS CERTIFICATE VERIFICATION
       ====================================== */

    if (
      await checkHttps(
        db,
        id
      ) !== "transport_ready"
    ) {
      return "https_pending";
    }

    /* ======================================
       REQUEST PUBLICATION VERIFICATION PERMIT
       ====================================== */

    const permit =
      await publicationGate(
        db,
        id,
        api,
        true
      );

    if (!permit) {
      return "pending";
    }

    const {
      validUntil,
      ...binding
    } = permit;

    const host =
      binding.target.host;

    const httpsRef = db.doc(
      "coreWebsiteHttps/" + id
    );

    const evidence = (
      await httpsRef.get()
    ).data();

    /* ======================================
       VERIFY CURRENT HTTPS SESSION
       ====================================== */

    if (
      evidence?.started !==
        binding.httpsStarted ||

      evidence.session !==
        binding.session ||

      !equal(
        evidence.target,
        binding.target
      ) ||

      !Array.isArray(
        evidence.checks
      ) ||

      !evidence.checks.length ||

      evidence.checks.length > 16 ||

      validUntil - Date.now() < 16000
    ) {
      return "pending";
    }

    /* ======================================
       VERIFY EACH AUTHORISED HOSTING ADDRESS
       ====================================== */

    const results =
      await Promise.allSettled(
        evidence.checks.map(
          async (edge) => {
            if (!isIP(edge.ip)) {
              throw Error(
                "Invalid address"
              );
            }

            /* ==============================
               CREATE ONE-TIME REQUEST TOKEN
               ============================== */

            const token =
              random();

            const item = {
              host,

              until:
                Math.min(
                  validUntil,

                  Date.now() + 15000
                )
            };

            pending.set(
              token,
              item
            );

            try {
              /* ============================
                 REQUEST EXTERNAL HOMEPAGE
                 ============================ */

              const result =
                await readPage(
                  https,

                  {
                    hostname:
                      edge.ip,

                    servername:
                      host,

                    port:
                      443,

                    minVersion:
                      "TLSv1.2",

                    rejectUnauthorized:
                      true,

                    headers: {
                      Host:
                        host,

                      [header]:
                        token,

                      "Accept-Encoding":
                        "identity",

                      "Cache-Control":
                        "no-cache",

                      Connection:
                        "close"
                    }
                  },

                  edge
                );

              /* ============================
                 COMPARE WEBSITE CONTENT AND
                 ONE-TIME RESPONSE EVIDENCE
                 ============================ */

              if (
                !item.proof ||

                result.proof !==
                  item.proof ||

                item.digest !==
                  hash(result.body) ||

                Date.now() >=
                  item.until
              ) {
                throw Error(
                  "Unexpected homepage"
                );
              }

              return {
                ip:
                  edge.ip,

                digest:
                  item.digest,

                fingerprint:
                  edge.fingerprint
              };
            } finally {
              pending.delete(token);
            }
          }
        )
      );

    /* ======================================
       REVALIDATE PUBLICATION AUTHORISATION
       ====================================== */

    const current =
      await publicationGate(
        db,
        id,
        api
      );

    if (!current) {
      return "pending";
    }

    const {
      validUntil: expiry,
      ...latest
    } = current;

    if (
      !equal(
        latest,
        binding
      )
    ) {
      return "superseded";
    }

    const passed =
      results.every(
        (result) =>
          result.status === "fulfilled"
      );

    /* ======================================
       SAVE WEBSITE VERIFICATION RESULTS
       ====================================== */

    return db.runTransaction(
      async (tx) => {
        const [
          permission,
          transport,
          runtime
        ] = await tx.getAll(
          db.doc(
            "coreWebsitePublications/" + id
          ),

          httpsRef,

          db.doc(
            "coreWebsiteRuntimes/" + id
          )
        );

        const now =
          Date.now();

        const until =
          Math.min(
            validUntil,

            expiry,

            permission.get("validUntil"),

            runtime.get("leaseUntil")
          );

        /* ==================================
           REJECT EXPIRED OR CHANGED SESSIONS
           ================================== */

        if (
          !(until > now) ||

          permission.get("state") !==
            "probe_authorised" ||

          !equal(
            permission.get("binding"),
            binding
          ) ||

          !equal(
            transport.data(),
            evidence
          ) ||

          runtime.get("state") !==
            "private_running" ||

          runtime.get("public") !== false ||

          !runtime.get("token") ||

          hash(
            runtime.get("token")
          ) !== binding.session
        ) {
          return "superseded";
        }

        const state =
          passed
            ? "route_verified"
            : "route_failed";

        /* ==================================
           RECORD ROUTING VERIFICATION
           ================================== */

        tx.set(
          db.doc(
            "coreWebsiteRouteChecks/" + id
          ),

          {
            state,

            binding,

            checkedAt:
              now,

            validUntil:
              passed
                ? until
                : 0,

            checks:
              passed
                ? results.map(
                    (result) =>
                      result.value
                  )
                : []
          }
        );

        return state;
      }
    );
  }

  return {
    server,
    verify
  };
}

/* ==========================================
   DIRECT ROUTING VERIFICATION WORKER STARTUP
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
    id,
    socketPath
  ] = process.argv;

  let server;

  let db;

  try {
    /* ======================================
       VALIDATE PRIVATE WEBSITE GATEWAY
       ====================================== */

    if (
      !socketPath?.startsWith("/") ||

      !socketPath.endsWith(
        "/gateway.sock"
      )
    ) {
      throw Error(
        "Private gateway required"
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
       START LOCAL VERIFICATION SERVICE
       ====================================== */

    const verifier =
      routeVerifier(
        db,
        api,
        socketPath
      );

    server =
      verifier.server;

    server.listen(
      8787,

      "127.0.0.1"
    );

    await once(
      server,
      "listening"
    );

    /* ======================================
       EXECUTE WEBSITE ROUTING VERIFICATION
       ====================================== */

    const state =
      await verifier.verify(id);

    console.info(
      "Website routing check",

      state
    );

    if (state !== "route_verified") {
      process.exitCode = 2;
    }
  } catch {
    console.error(
      "Website routing check unavailable"
    );

    process.exitCode = 1;
  } finally {
    /* ======================================
       CONTROLLED VERIFICATION SHUTDOWN
       ====================================== */

    server?.close();

    server?.closeAllConnections();

    await db?.terminate();
  }
}
