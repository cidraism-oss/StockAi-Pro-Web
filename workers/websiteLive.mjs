import {
  request
} from "node:https";

import {
  isIP
} from "node:net";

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
  activation,
  publicService
} from "./websitePublicService.mjs";

/* ==========================================
   STOCKAI-PRO
   LIVE WEBSITE CONFIRMATION SERVICE
   ========================================== */

const valid = (value) =>
  typeof value === "string" &&
  /^[a-f0-9]{64}$/.test(value);

/* ==========================================
   NORMALISE AUTHORISED HOSTING ADDRESSES
   ========================================== */

function address(ip) {
  if (isIP(ip) === 4) {
    return ip;
  }

  if (
    isIP(ip) === 6 &&
    !ip.includes("%")
  ) {
    return new URL(
      "https://[" + ip + "]/"
    ).hostname.slice(
      1,
      -1
    );
  }

  throw Error(
    "Invalid hosting address"
  );
}

/* ==========================================
   VERIFY ORDINARY PUBLIC HOMEPAGE ACCESS
   ========================================== */

function homepage(
  host,
  edge,
  allowed
) {
  if (
    !allowed.has(
      address(edge.ip)
    ) ||

    !valid(edge.digest)
  ) {
    throw Error(
      "Unknown hosting destination"
    );
  }

  return new Promise(
    (resolve, reject) => {
      /* ====================================
         REQUEST WEBSITE AS A NORMAL VISITOR
         ==================================== */

      const req = request(
        {
          hostname:
            edge.ip,

          servername:
            host,

          port:
            443,

          path:
            "/",

          method:
            "GET",

          headers: {
            Host:
              host,

            "Accept-Encoding":
              "identity",

            "Cache-Control":
              "no-cache"
          },

          agent:
            false,

          rejectUnauthorized:
            true,

          minVersion:
            "TLSv1.2",

          signal:
            AbortSignal.timeout(
              12000
            )
        },

        async (res) => {
          try {
            /* ==============================
               VERIFY PUBLIC CERTIFICATE
               ============================== */

            const cert =
              res.socket
                .getPeerX509Certificate();

            if (
              !res.socket.authorized ||

              cert.fingerprint256 !==
                edge.fingerprint ||

              !cert.checkHost(
                host,

                {
                  subject:
                    "never"
                }
              ) ||

              res.statusCode !== 200 ||

              res.headers["content-type"]
                ?.split(";")[0]
                .trim() !== "text/html" ||

              (
                res.headers[
                  "content-encoding"
                ] ?? "identity"
              ) !== "identity" ||

              res.headers[
                "x-stockai-proof"
              ] !== undefined
            ) {
              throw Error(
                "Public homepage unavailable"
              );
            }

            /* ==============================
               RETRIEVE PUBLIC WEBSITE CONTENT
               ============================== */

            const chunks = [];

            let size = 0;

            for await (
              const chunk of res
            ) {
              size += chunk.length;

              if (
                size > 4194304
              ) {
                throw Error(
                  "Homepage too large"
                );
              }

              chunks.push(chunk);
            }

            /* ==============================
               COMPARE PUBLIC HOMEPAGE WITH
               VERIFIED CUSTOMER WEBSITE
               ============================== */

            if (
              !res.complete ||

              !size ||

              hash(
                Buffer.concat(chunks)
              ) !== edge.digest
            ) {
              throw Error(
                "Homepage changed"
              );
            }

            resolve(true);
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
   CONFIRM CUSTOMER WEBSITE LIVE STATUS
   ========================================== */

export async function confirmLive(
  db,
  id,
  api,
  service
) {
  if (!valid(id)) {
    throw Error(
      "Invalid review"
    );
  }

  const ref = db.doc(
    "coreWebsiteLive/" + id
  );

  const route = db.doc(
    "coreWebsiteRouteChecks/" + id
  );

  const started =
    Date.now();

  let state =
    "verifying";

  let grant;

  let evidence;

  try {
    /* ======================================
       REFRESH WEBSITE PUBLICATION ACCESS
       ====================================== */

    if (
      await service.refresh(id)
    ) {
      grant = await activation(
        db,
        id,
        api
      );

      evidence = (
        await route.get()
      ).data();

      /* ====================================
         VALIDATE EXTERNAL ROUTING EVIDENCE
         ==================================== */

      if (
        grant &&

        grant.binding.target.reviewId ===
          id &&

        evidence?.state ===
          "route_verified" &&

        equal(
          evidence.binding,
          grant.binding
        ) &&

        evidence.checks.length > 0 &&

        evidence.checks.length <= 16
      ) {
        /* ==================================
           LOAD AUTHORISED HOSTING ADDRESSES
           ================================== */

        const allowed = new Set(
          (
            process.env.STOCKAI_HTTPS_EDGE_IPS ||
            ""
          )
            .split(",")
            .map(
              (ip) =>
                address(
                  ip.trim()
                )
            )
        );

        /* ==================================
           TEST ORDINARY VISITOR ACCESS
           THROUGH EACH HOSTING ADDRESS
           ================================== */

        const results =
          await Promise.allSettled(
            evidence.checks.map(
              async (edge) =>
                homepage(
                  grant.binding.target.host,

                  edge,

                  allowed
                )
            )
          );

        /* ==================================
           REQUIRE ALL HOSTING CHECKS TO PASS
           ================================== */

        if (
          results.every(
            (result) =>
              result.status === "fulfilled"
          )
        ) {
          /* ================================
             RECHECK PUBLICATION AUTHORISATION
             ================================ */

          const current =
            await activation(
              db,
              id,
              api
            );

          if (
            current &&

            equal(
              current.binding,
              grant.binding
            )
          ) {
            grant.until =
              Math.min(
                grant.until,

                current.until
              );

            state = "live";
          }
        }
      }
    }
  } catch {
    state = "verifying";
  }

  /* ========================================
     SAFELY RECORD WEBSITE LIFECYCLE STATUS
     ======================================== */

  return db.runTransaction(
    async (tx) => {
      const [
        prior,
        check,
        permit,
        runtime
      ] = await tx.getAll(
        ref,

        route,

        db.doc(
          "coreWebsitePublications/" + id
        ),

        db.doc(
          "coreWebsiteRuntimes/" + id
        )
      );

      /* ====================================
         PREVENT OUTDATED STATUS OVERWRITES
         ==================================== */

      if (
        prior.get("started") >= started
      ) {
        return "superseded";
      }

      const now =
        Date.now();

      /* ====================================
         PRESERVE ORIGINAL WEBSITE LAUNCH DATE
         ==================================== */

      const first =
        prior.get("firstLiveAt") ??
        null;

      /* ====================================
         FINAL WEBSITE CONFIRMATION
         ==================================== */

      const confirmed =
        state === "live" &&

        grant.until > now &&

        equal(
          check.data(),
          evidence
        ) &&

        permit.get("state") ===
          "probe_authorised" &&

        equal(
          permit.get("binding"),

          grant.binding
        ) &&

        permit.get("validUntil") >
          now &&

        runtime.get("state") ===
          "private_running" &&

        runtime.get("public") ===
          false &&

        runtime.get("leaseUntil") >
          now &&

        !!runtime.get("token") &&

        hash(
          runtime.get("token")
        ) === grant.binding.session &&

        equal(
          runtime.get("plan.target"),

          grant.binding.target
        );

      /* ====================================
         DETERMINE CURRENT WEBSITE STATUS
         ==================================== */

      const status =
        confirmed

          ? "live"

          : first

            ? "rechecking"

            : "verifying";

      /* ====================================
         STORE CUSTOMER WEBSITE LIVE RECORD
         ==================================== */

      tx.set(
        ref,

        {
          reviewId:
            id,

          state:
            status,

          started,

          checkedAt:
            now,

          firstLiveAt:
            first ??
            (
              confirmed
                ? now
                : null
            ),

          lastLiveAt:
            confirmed

              ? now

              : prior.get("lastLiveAt") ??
                null,

          validUntil:
            confirmed

              ? Math.min(
                  grant.until,

                  permit.get("validUntil"),

                  runtime.get("leaseUntil"),

                  evidence.validUntil
                )

              : 0,

          binding:
            confirmed

              ? grant.binding

              : null,

          url:
            confirmed

              ? "https://" +
                grant.binding.target.host +
                "/"

              : null
        }
      );

      return status;
    }
  );
}

/* ==========================================
   DIRECT LIVE WEBSITE SERVICE STARTUP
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
       VALIDATE PRODUCTION HOSTING SETTINGS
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
        "Invalid live service configuration"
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
       INITIALISE PUBLIC WEBSITE SERVICE
       ====================================== */

    service =
      publicService(
        db,

        api,

        socketPath,

        ids
      );

    /* ======================================
       INITIALISE ROUTING AND DELIVERY PORTS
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
       CONTINUOUS WEBSITE LIFECYCLE MONITORING
       ====================================== */

    await Promise.all(
      ids.map(
        async (id) => {
          while (
            !stop.signal.aborted
          ) {
            let delay = 5000;

            try {
              const status =
                await confirmLive(
                  db,

                  id,

                  api,

                  service
                );

              if (
                status === "live"
              ) {
                delay = 15000;
              }
            } catch {
              console.error(
                "Website status update failed",

                id
              );
            }

            await sleep(
              delay,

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
      "Website live service unavailable"
    );

    process.exitCode = 1;
  } finally {
    /* ======================================
       CONTROLLED SERVICE SHUTDOWN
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
