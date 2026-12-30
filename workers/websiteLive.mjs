import { request } from "node:https";
import { isIP } from "node:net";
import { once } from "node:events";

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

const valid = x =>
  typeof x === "string" &&
  /^[a-f0-9]{64}$/.test(x);

/* ==========================================
   NORMALISE HOSTING ADDRESSES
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
    ).hostname.slice(1, -1);
  }

  throw Error("Invalid hosting address");
}

/* ==========================================
   VERIFY PUBLIC WEBSITE HOMEPAGE
   ========================================== */

function homepage(
  host,
  edge,
  allowed
) {
  if (
    !allowed.has(address(edge.ip)) ||
    !valid(edge.digest)
  ) {
    throw Error(
      "Unknown hosting destination"
    );
  }

  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: edge.ip,
        servername: host,
        port: 443,
        path: "/",
        method: "GET",

        headers: {
          Host: host,
          "Accept-Encoding": "identity",
          "Cache-Control": "no-cache"
        },

        agent: false,
        rejectUnauthorized: true,
        minVersion: "TLSv1.2",
        signal: AbortSignal.timeout(12000)
      },

      async res => {
        try {
          const cert =
            res.socket.getPeerX509Certificate();

          if (
            !res.socket.authorized ||

            cert.fingerprint256 !==
              edge.fingerprint ||

            !cert.checkHost(
              host,
              { subject: "never" }
            ) ||

            res.statusCode !== 200 ||

            res.headers["content-type"]
              ?.split(";")[0]
              .trim() !== "text/html" ||

            (
              res.headers["content-encoding"] ??
              "identity"
            ) !== "identity" ||

            res.headers["x-stockai-proof"] !==
              undefined
          ) {
            throw Error(
              "Public homepage unavailable"
            );
          }

          const chunks = [];

          let size = 0;

          for await (const chunk of res) {
            size += chunk.length;

            if (size > 4194304) {
              throw Error(
                "Homepage too large"
              );
            }

            chunks.push(chunk);
          }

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

    req.once("error", reject);

    req.end();
  });
}

/* ==========================================
   CONFIRM WEBSITE LIVE STATUS
   ========================================== */

export async function confirmLive(
  db,
  id,
  api,
  service
) {
  if (!valid(id)) {
    throw Error("Invalid review");
  }

  const ref = db.doc(
    "coreWebsiteLive/" + id
  );

  const route = db.doc(
    "coreWebsiteRouteChecks/" + id
  );

  const started = Date.now();

  let state = "verifying";
  let grant;
  let evidence;

  try {
    if (await service.refresh(id)) {
      grant = await activation(
        db,
        id,
        api
      );

      evidence = (
        await route.get()
      ).data();

      if (
        grant &&

        grant.binding.target.reviewId === id &&

        evidence?.state ===
          "route_verified" &&

        equal(
          evidence.binding,
          grant.binding
        ) &&

        evidence.checks.length > 0 &&
        evidence.checks.length <= 16
      ) {
        const allowed = new Set(
          (
            process.env.STOCKAI_HTTPS_EDGE_IPS ||
            ""
          )
            .split(",")
            .map(
              ip => address(ip.trim())
            )
        );

        /* VERIFY ALL HOSTING LOCATIONS */

        const results =
          await Promise.allSettled(
            evidence.checks.map(
              async edge =>
                homepage(
                  grant.binding.target.host,
                  edge,
                  allowed
                )
            )
          );

        if (
          results.every(
            result =>
              result.status === "fulfilled"
          )
        ) {
          const current = await activation(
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
            grant.until = Math.min(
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
     RECORD WEBSITE LIFECYCLE
     ======================================== */

  return db.runTransaction(async tx => {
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

    if (
      prior.get("started") >= started
    ) {
      return "superseded";
    }

    const now = Date.now();

    const first =
      prior.get("firstLiveAt") ?? null;

    /* FINAL PUBLICATION CHECK */

    const confirmed =
      state === "live" &&

      grant.until > now &&

      evidence.validUntil > now &&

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

      permit.get("validUntil") > now &&

      runtime.get("state") ===
        "private_running" &&

      runtime.get("public") === false &&

      runtime.get("leaseUntil") > now &&

      !!runtime.get("token") &&

      hash(
        runtime.get("token")
      ) === grant.binding.session &&

      equal(
        runtime.get("plan.target"),
        grant.binding.target
      );

    const status = confirmed
      ? "live"
      : first
        ? "rechecking"
        : "verifying";

    /* ======================================
       CREATE VERIFIED LIVE RECORD
       ====================================== */

    const live = {
      reviewId: id,

      state: status,

      started,

      checkedAt: now,

      firstLiveAt:
        first ?? (
          confirmed
            ? now
            : null
        ),

      lastLiveAt:
        confirmed
          ? now
          : prior.get("lastLiveAt") ?? null,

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
    };

    /* ======================================
       CONNECT VERIFIED CUSTOMER DATABASE
       ====================================== */

    const linked =
      confirmed &&
      (
        (
          prior.get("linked") === true &&

          equal(
            prior.get("binding"),
            grant.binding
          )
        ) ||

        await api.bindConfirmedWebsite(
          db,
          tx,
          id,
          live
        )
      );

    /* SAVE LIVE AND DATABASE STATUS */

    tx.set(ref, {
      ...live,
      linked
    });

    return status;
  });
}

/* ==========================================
   DIRECT WEBSITE SERVICE STARTUP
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

  const stop = new AbortController();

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
        "Invalid live service configuration"
      );
    }

    await loadService();

    const api = await import(
      "../src/lib/productionAccess.ts"
    );

    const { database } = await import(
      "../src/lib/store.ts"
    );

    db = database();

    service = publicService(
      db,
      api,
      socketPath,
      ids
    );

    /* INITIALISE PUBLIC WEBSITE PORTS */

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

    /* CONTINUOUS WEBSITE MONITORING */

    await Promise.all(
      ids.map(async id => {
        while (!stop.signal.aborted) {
          let delay = 5000;

          try {
            const result = await confirmLive(
              db,
              id,
              api,
              service
            );

            if (result === "live") {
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
              signal: stop.signal
            }
          ).catch(() => {});
        }
      })
    );
  } catch {
    console.error(
      "Website live service unavailable"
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
