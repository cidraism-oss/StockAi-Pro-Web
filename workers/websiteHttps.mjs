import {
  Resolver
} from "node:dns/promises";

import {
  request
} from "node:https";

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

/* ==========================================
   STOCKAI-PRO
   WEBSITE HTTPS READINESS VERIFICATION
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
    "Invalid edge address"
  );
}

/* ==========================================
   VERIFY CUSTOMER DOMAIN DNS RECORDS
   ========================================== */

async function resolveEdge(
  host,
  allowed
) {
  const dns = new Resolver({
    timeout: 2000,

    tries: 2
  });

  const timer = setTimeout(
    () => dns.cancel(),

    6000
  );

  try {
    /* ======================================
       CHECK IPV4 AND IPV6 RECORDS
       ====================================== */

    const results = await Promise.all(
      [
        "A",
        "AAAA"
      ].map(
        async (type) => {
          try {
            return await dns.resolve(
              host + ".",

              type
            );
          } catch (error) {
            if (
              error.code === "ENODATA"
            ) {
              return [];
            }

            throw error;
          }
        }
      )
    );

    /* ======================================
       REMOVE DUPLICATE HOSTING ADDRESSES
       ====================================== */

    const ips = [
      ...new Set(
        results
          .flat()
          .map(address)
      )
    ].sort();

    /* ======================================
       REQUIRE AUTHORISED HOSTING ADDRESSES
       ====================================== */

    if (
      !ips.length ||

      ips.length > 16 ||

      ips.some(
        (ip) =>
          !allowed.has(ip)
      )
    ) {
      throw Error(
        "DNS does not match hosting"
      );
    }

    return ips;
  } finally {
    clearTimeout(timer);
  }
}

/* ==========================================
   VERIFY INDIVIDUAL HTTPS CONNECTION
   ========================================== */

function probe(
  host,
  ip
) {
  return new Promise(
    (resolve, reject) => {
      const req = request(
        {
          hostname:
            ip,

          servername:
            host,

          port:
            443,

          method:
            "HEAD",

          path:
            "/",

          headers: {
            Host:
              host,

            Connection:
              "close"
          },

          agent:
            false,

          minVersion:
            "TLSv1.2",

          rejectUnauthorized:
            true,

          signal:
            AbortSignal.timeout(
              8000
            )
        },

        (res) => {
          try {
            const socket =
              res.socket;

            const cert =
              socket.getPeerX509Certificate();

            const expires =
              Date.parse(
                cert.validTo
              );

            /* ==============================
               VERIFY CERTIFICATE AND DOMAIN
               ============================== */

            if (
              !socket.authorized ||

              !cert.checkHost(
                host,

                {
                  subject:
                    "never"
                }
              ) ||

              !(
                expires >
                Date.now() + 300000
              ) ||

              res.statusCode < 200 ||

              res.statusCode >= 500
            ) {
              throw Error(
                "HTTPS unavailable"
              );
            }

            /* ==============================
               RETURN CERTIFICATE EVIDENCE
               ============================== */

            resolve({
              ip,

              expires,

              fingerprint:
                cert.fingerprint256,

              protocol:
                socket.getProtocol(),

              status:
                res.statusCode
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
   VERIFY CUSTOMER WEBSITE OWNERSHIP
   AND CURRENT HOSTING SESSION
   ========================================== */

async function inspect(
  db,
  tx,
  id
) {
  const runtime = db.doc(
    "coreWebsiteRuntimes/" + id
  );

  const row = await tx.get(
    runtime
  );

  const t =
    row.get("plan.target");

  const host =
    t?.host;

  const token =
    row.get("token");

  /* ========================================
     VALIDATE ACTIVE WEBSITE RUNTIME
     ======================================== */

  if (
    !t ||

    t.reviewId !== id ||

    !valid(t.digest) ||

    !t.owner ||

    !/^brief-[a-f0-9]{64}$/.test(
      t.job
    ) ||

    typeof host !== "string" ||

    host.length > 240 ||

    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(
      host
    ) ||

    ![
      "existing",
      "subdomain"
    ].includes(t.kind) ||

    (
      t.kind === "subdomain"

        ? host !==
          "site-" +
          hash(t.project).slice(0, 20) +
          ".sites.stockai-pro.co.za"

        : /(^|\.)stockai-pro\.co\.za$/.test(
            host
          )
    ) ||

    !token ||

    row.get("state") !==
      "private_running" ||

    row.get("public") !== false ||

    !(
      row.get("leaseUntil") >
      Date.now()
    )
  ) {
    throw Error(
      "Runtime unavailable"
    );
  }

  /* ========================================
     LOAD WEBSITE AND DOMAIN RECORDS
     ======================================== */

  const [
    route,
    domain,
    claim,
    deployment,
    platform,
    flags
  ] = await tx.getAll(
    db.doc(
      "coreWebsiteRoutes/" + host
    ),

    db.doc(
      "coreWebsiteDomains/" + id
    ),

    db.doc(
      "coreWebsiteHostnames/" + host
    ),

    db.doc(
      "coreWebsiteDeployments/" + id
    ),

    db.doc(
      "settings/platform"
    ),

    db.doc(
      "settings/coreEngines"
    )
  );

  /* ========================================
     VERIFY AUTHORISED WEBSITE DEPLOYMENT
     ======================================== */

  if (
    !platform.exists ||

    platform.get("maintenance") === true ||

    flags.get("core") !== true ||

    flags.get("website") !== true ||

    route.get("public") !== false ||

    route.get("state") !==
      "awaiting_runtime" ||

    route.get("runtimePath") !==
      runtime.path ||

    !equal(
      route.get("target"),
      t
    ) ||

    deployment.get("status") !==
      "routing_queued" ||

    deployment.get(
      "deploymentAuthorised"
    ) !== false ||

    deployment.get("hostname") !==
      host ||

    deployment.get("spec.digest") !==
      t.digest ||

    [
      domain,
      claim
    ].some(
      (record) =>
        record.get("state") !==
          "verified" ||

        [
          "reviewId",
          "host",
          "owner",
          "project",
          "job",
          "kind",
          "method",
          "verifiedAt"
        ].some(
          (field) =>
            t[field] == null ||

            record.get(field) !==
              t[field]
        )
    )
  ) {
    throw Error(
      "Route unavailable"
    );
  }

  /* ========================================
     RETURN VERIFIED HOSTING SESSION
     ======================================== */

  return {
    target:
      t,

    session:
      hash(token)
  };
}

/* ==========================================
   EXECUTE WEBSITE HTTPS READINESS CHECK
   ========================================== */

export async function checkHttps(
  db,
  id
) {
  if (!valid(id)) {
    throw Error(
      "Invalid review"
    );
  }

  /* ========================================
     LOAD AUTHORISED PRODUCTION HOSTING IPS
     ======================================== */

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

  const ref = db.doc(
    "coreWebsiteHttps/" + id
  );

  /* ========================================
     VALIDATE WEBSITE BEFORE NETWORK CHECK
     ======================================== */

  const initial =
    await db.runTransaction(
      (tx) =>
        inspect(
          db,
          tx,
          id
        )
    );

  const started =
    Date.now();

  const host =
    initial.target.host;

  let checks = [];

  let state =
    "dns_pending";

  try {
    /* ======================================
       VERIFY CUSTOMER DNS DESTINATION
       ====================================== */

    const ips =
      await resolveEdge(
        host,
        allowed
      );

    state =
      "https_pending";

    /* ======================================
       VERIFY ALL AUTHORISED HTTPS ENDPOINTS
       ====================================== */

    checks = await Promise.all(
      ips.map(
        (ip) =>
          probe(
            host,
            ip
          )
      )
    );

    state =
      "transport_ready";
  } catch {
    checks = [];
  }

  /* ========================================
     SAVE VERIFIED HTTPS READINESS EVIDENCE
     ======================================== */

  return db.runTransaction(
    async (tx) => {
      /* ====================================
         RECHECK CURRENT WEBSITE OWNERSHIP
         ==================================== */

      const current =
        await inspect(
          db,
          tx,
          id
        );

      const prior =
        await tx.get(ref);

      /* ====================================
         REJECT OUTDATED VERIFICATION RESULTS
         ==================================== */

      if (
        !equal(
          initial,
          current
        ) ||

        prior.get("started") >= started
      ) {
        return "superseded";
      }

      const checkedAt =
        Date.now();

      const ready =
        state === "transport_ready";

      /* ====================================
         STORE TIME-LIMITED HTTPS VALIDATION
         ==================================== */

      tx.set(
        ref,

        {
          ...initial,

          state,

          started,

          checkedAt,

          checks,

          validUntil:
            ready
              ? Math.min(
                  started + 300000,

                  ...checks.map(
                    (check) =>
                      check.expires
                  )
                )
              : 0
        }
      );

      return state;
    }
  );
}

/* ==========================================
   DIRECT HTTPS VERIFICATION WORKER STARTUP
   ========================================== */

if (
  process.argv[1] &&

  pathToFileURL(
    process.argv[1]
  ).href === import.meta.url
) {
  let db;

  try {
    /* ======================================
       LOAD STOCKAI ENGINE SERVICES
       ====================================== */

    await loadService();

    const {
      database
    } = await import(
      "../src/lib/store.ts"
    );

    db = database();

    /* ======================================
       EXECUTE CUSTOMER HTTPS VALIDATION
       ====================================== */

    const state =
      await checkHttps(
        db,

        process.argv[2]
      );

    console.info(
      "Website HTTPS check",

      state
    );

    if (
      state !== "transport_ready"
    ) {
      process.exitCode = 2;
    }
  } catch {
    console.error(
      "Website HTTPS check unavailable"
    );

    process.exitCode = 1;
  } finally {
    await db?.terminate();
  }
}
