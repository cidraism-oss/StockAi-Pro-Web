import {
  execFileSync
} from "node:child_process";

import {
  randomUUID
} from "node:crypto";

import {
  isDeepStrictEqual as equal
} from "node:util";

import {
  setTimeout as sleep
} from "node:timers/promises";

import {
  pathToFileURL
} from "node:url";

import {
  access,
  hash
} from "../src/lib/previewAccess.mjs";

import {
  verifySource
} from "../src/lib/releaseSource.mjs";

import {
  loadService
} from "./startWebsite.mjs";

import {
  startDemo
} from "./demoHost.mjs";

/* ==========================================
   STOCKAI-PRO
   PRIVATE WEBSITE RUNTIME EXECUTION WORKER
   ========================================== */

const valid = (value) =>
  typeof value === "string" &&
  /^[a-f0-9]{64}$/.test(value);

/* ==========================================
   VALIDATE WEBSITE RUNTIME AUTHORISATION
   ========================================== */

async function inspect(
  db,
  tx,
  row,
  image,
  api
) {
  const id = row.id;

  const plan =
    row.get("plan");

  const t = plan?.target;

  const key = plan?.directory;

  /* ========================================
     VERIFY RUNTIME IDENTITY AND ISOLATION
     ======================================== */

  if (
    !t ||

    !key ||

    t.reviewId !== id ||

    t.image !== image ||

    row.get("public") !== false ||

    !valid(t.digest) ||

    !/^brief-[a-f0-9]{64}$/.test(
      t.job
    ) ||

    !t.owner ||

    t.owner ===
      process.env.CORE_TEST_CUSTOMER_UID ||

    !/^[a-z0-9.-]{1,240}$/.test(
      t.host
    ) ||

    t.sourcePath !==
      "coreWebsiteProductionSources/" + id ||

    plan.routePath !==
      "coreWebsiteRoutes/" + t.host ||

    plan.deploymentPath !==
      "coreWebsiteDeployments/" + id ||

    plan.containerName !==
      "stockai-web-" + id ||

    !equal(
      plan.isolation,
      {
        network: "none",

        readOnly: true,

        privileged: false,

        user: "1000:1000"
      }
    ) ||

    key.product !==
      hash("website-demo-v1:" + t.job) ||

    !/^package-v1-[a-f0-9]{64}$/.test(
      key.pack
    ) ||

    key.release !== hash(key.pack)
  ) {
    throw Error(
      "Invalid runtime plan"
    );
  }

  /* ========================================
     VALIDATE CUSTOMER ACCOUNT
     ======================================== */

  await api.checkAccount(
    db,
    tx,
    t.owner
  );

  const rights = await access(
    db,
    tx,
    t.job,
    t.owner
  );

  if (
    rights?.mode !== "live" ||

    rights.project !== t.project ||

    id !== hash(
      JSON.stringify([
        "live",
        t.owner,
        t.project,
        t.job,
        rights.receipt
      ])
    )
  ) {
    throw Error(
      "Purchase unavailable"
    );
  }

  /* ========================================
     LOAD PRODUCTION WEBSITE RECORDS
     ======================================== */

  const [
    route,
    deployment,
    domain,
    claim,
    source,
    link,
    payment,
    review,
    platform,
    flags
  ] = await tx.getAll(
    db.doc(
      plan.routePath
    ),

    db.doc(
      plan.deploymentPath
    ),

    db.doc(
      "coreWebsiteDomains/" + id
    ),

    db.doc(
      "coreWebsiteHostnames/" + t.host
    ),

    db.doc(
      t.sourcePath
    ),

    db.doc(
      "coreProductLinks/" + key.product
    ),

    db.doc(
      "coreWebsitePayments/" + t.job
    ),

    db.doc(
      "coreWebsiteReviews/" + id
    ),

    db.doc(
      "settings/platform"
    ),

    db.doc(
      "settings/coreEngines"
    )
  );

  const d =
    deployment.data();

  const s =
    d?.spec;

  const input =
    source.data();

  /* ========================================
     VERIFY PLATFORM AND PAYMENT STATUS
     ======================================== */

  if (
    !platform.exists ||

    platform.get("maintenance") === true ||

    flags.get("core") !== true ||

    flags.get("website") !== true ||

    payment.get("state") !== "verified" ||

    payment.get("uid") !== t.owner ||

    payment.get("project") !== t.project ||

    payment.get("mode") !== "live" ||

    review.get("state") !== "approved" ||

    review.get("receipt") !== rights.receipt ||

    route.get("state") !==
      "awaiting_runtime" ||

    route.get("public") !== false ||

    route.get("runtimePath") !==
      row.ref.path ||

    !equal(
      route.get("target"),
      t
    ) ||

    d?.status !== "routing_queued" ||

    d.deploymentAuthorised !== false ||

    d.routePath !== route.ref.path ||

    d.hostname !== t.host ||

    d.reason !== "passed" ||

    d.hostingCheck !== t.hostingCheck ||

    d.expectedKeyVersion !==
      key.expectedKeyVersion ||

    !s ||

    s.mode !== "live" ||

    s.receipt !== rights.receipt ||

    s.directory?.product !== key.product ||

    s.directory.pack !== key.pack ||

    [
      "reviewId",
      "owner",
      "job",
      "project",
      "digest",
      "sourcePath",
      "image"
    ].some(
      (field) =>
        s[field] !== t[field]
    ) ||

    [
      domain,
      claim
    ].some(
      (record) =>
        record.get("state") !== "verified" ||

        [
          "reviewId",
          "owner",
          "job",
          "project",
          "host",
          "verifiedAt",
          "method",
          "kind"
        ].some(
          (field) =>
            record.get(field) !== t[field]
        )
    ) ||

    link.get("paused") !== false ||

    link.get("job") !== t.job ||

    link.get("version") !==
      key.expectedKeyVersion ||

    link.get("permission") !==
      "directory" ||

    !input ||

    input.status !==
      "converted_checks_passed" ||

    input.reason !== "passed" ||

    input.format !==
      "production-source-v1" ||

    input.deploymentAuthorised !== false ||

    input.checkedDigest !== t.digest ||

    input.directoryRelease !== key.release ||

    input.product !== key.product ||

    !Number.isInteger(input.count) ||

    input.count < 1 ||

    input.count > 20 ||

    [
      "reviewId",
      "owner",
      "job",
      "project",
      "digest",
      "mode",
      "receipt",
      "convertedCheck",
      "sourceDigest",
      "fingerprint",
      "databaseSchemaId"
    ].some(
      (field) =>
        input[field] !== s[field]
    )
  ) {
    throw Error(
      "Runtime authorisation changed"
    );
  }

  return {
    plan,

    input,

    source:
      source.ref
  };
}

/* ==========================================
   EXECUTE INDIVIDUAL CUSTOMER WEBSITE
   ========================================== */

export async function runPrivate(
  db,
  id,
  image,
  signal,
  api,
  launch = startDemo
) {
  if (
    !valid(id) ||
    !valid(image)
  ) {
    throw Error(
      "Invalid runtime identity"
    );
  }

  const ref = db.doc(
    "coreWebsiteRuntimes/" + id
  );

  const token = randomUUID();

  /* ========================================
     ACQUIRE EXCLUSIVE RUNTIME LEASE
     ======================================== */

  const claim = await db.runTransaction(
    async (tx) => {
      const row = await tx.get(ref);

      const state =
        row.get("state");

      if (
        ![
          "queued",
          "starting",
          "private_running"
        ].includes(state) ||

        (
          state !== "queued" &&

          !(
            row.get("leaseUntil") <=
            Date.now()
          )
        )
      ) {
        return null;
      }

      const auth = await inspect(
        db,
        tx,
        row,
        image,
        api
      );

      const attempts =
        row.get("attempts");

      /* ====================================
         LIMIT REPEATED EXECUTION FAILURES
         ==================================== */

      if (
        !Number.isSafeInteger(attempts) ||

        attempts < 0 ||

        attempts >= 3
      ) {
        tx.update(
          ref,
          {
            state: "held",

            leaseUntil: 0,

            token: null
          }
        );

        return null;
      }

      const until =
        Date.now() + 240000;

      tx.update(
        ref,
        {
          state: "starting",

          token,

          leaseUntil:
            until,

          attempts:
            attempts + 1
        }
      );

      return {
        ...auth,

        until,

        attempt:
          attempts + 1
      };
    }
  );

  if (!claim) {
    return false;
  }

  let host;

  let timer;

  let clean = false;

  const stop =
    new AbortController();

  const active = AbortSignal.any([
    signal,

    stop.signal
  ]);

  /* ========================================
     AUTOMATIC LEASE EXPIRY PROTECTION
     ======================================== */

  function arm(until) {
    clearTimeout(timer);

    timer = setTimeout(
      () => stop.abort(),

      Math.max(
        1,
        until - Date.now() - 5000
      )
    );
  }

  arm(claim.until);

  try {
    const {
      input,
      source
    } = claim;

    /* ======================================
       RETRIEVE VERIFIED WEBSITE SOURCE
       ====================================== */

    const chunks = await db.getAll(
      ...Array.from(
        {
          length:
            input.count
        },

        (_, i) =>
          source
            .collection("chunks")
            .doc(String(i))
      )
    );

    const parts = chunks.map(
      (chunk) =>
        chunk.get("data")
    );

    /* ======================================
       VERIFY COMPLETE SOURCE PACKAGE
       ====================================== */

    const entries = verifySource(
      input,
      parts,
      true
    );

    const bytes =
      Buffer.concat(parts);

    const files =
      new Map();

    let offset = 0;

    /* ======================================
       RECONSTRUCT WEBSITE FILES
       ====================================== */

    for (
      const {
        path,
        size
      } of entries
    ) {
      files.set(
        path,

        bytes.toString(
          "utf8",
          offset,
          offset + size
        )
      );

      offset += size;
    }

    active.throwIfAborted();

    /* ======================================
       ESTABLISH CONTROLLED RUNTIME LIFETIME

       Recycle before the existing isolated
       container reaches its maximum lifetime.
       ====================================== */

    const end =
      Date.now() + 30 * 60000;

    /* ======================================
       START ISOLATED CUSTOMER WEBSITE

       Private credentials are deliberately
       excluded from the website source.
       ====================================== */

    host = await launch(
      image,

      {
        base:
          input.base,

        digest:
          input.digest,

        files
      },

      active
    );

    /* ======================================
       CONTINUOUS WEBSITE HEALTH MONITORING
       ====================================== */

    while (
      Date.now() < end
    ) {
      active.throwIfAborted();

      const page = await host.page(
        "/"
      );

      if (
        host.closed ||

        page.status !== 200 ||

        page.type !== "text/html" ||

        !page.body.length
      ) {
        throw Error(
          "Private website unavailable"
        );
      }

      /* ====================================
         RENEW AUTHORISED RUNTIME LEASE
         ==================================== */

      const until = await db.runTransaction(
        async (tx) => {
          const row = await tx.get(ref);

          if (
            row.get("token") !== token ||

            row.get("leaseUntil") <=
              Date.now() ||

            ![
              "starting",
              "private_running"
            ].includes(
              row.get("state")
            ) ||

            !equal(
              row.get("plan"),
              claim.plan
            )
          ) {
            throw Error(
              "Lease lost"
            );
          }

          /* =================================
             RECHECK CUSTOMER AUTHORISATION
             ================================= */

          const current = await inspect(
            db,
            tx,
            row,
            image,
            api
          );

          if (
            !equal(
              current.input,
              input
            )
          ) {
            throw Error(
              "Source changed"
            );
          }

          active.throwIfAborted();

          const now = Date.now();

          tx.update(
            ref,
            {
              state:
                "private_running",

              heartbeat:
                now,

              leaseUntil:
                now + 90000
            }
          );

          return now + 90000;
        }
      );

      arm(until);

      /* ====================================
         WAIT BEFORE NEXT HEALTH CHECK
         ==================================== */

      await sleep(
        30000,

        undefined,

        {
          signal:
            active
        }
      );
    }

    clean = true;
  } finally {
    /* ======================================
       SHUT DOWN CURRENT WEBSITE CONTAINER
       ====================================== */

    clearTimeout(timer);

    stop.abort();

    host?.close();

    /* ======================================
       RELEASE EXCLUSIVE RUNTIME LEASE
       ====================================== */

    await db.runTransaction(
      async (tx) => {
        const row = await tx.get(ref);

        if (
          row.get("token") !== token ||

          ![
            "starting",
            "private_running"
          ].includes(
            row.get("state")
          )
        ) {
          return;
        }

        const attempts =
          clean || signal.aborted
            ? 0
            : claim.attempt;

        tx.update(
          ref,
          {
            state:
              attempts >= 3
                ? "held"
                : "queued",

            attempts,

            token:
              null,

            leaseUntil:
              0,

            stoppedAt:
              Date.now()
          }
        );
      }
    );
  }

  return true;
}

/* ==========================================
   DIRECT WEBSITE RUNTIME WORKER STARTUP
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
       VERIFY HOSTING ENVIRONMENT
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

    const inspectHost = (...args) =>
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
       VERIFY ROOTLESS CONTAINER EXECUTION
       ====================================== */

    if (
      inspectHost(
        "info",
        "--format",
        "{{.Host.Security.Rootless}}"
      ) !== "true" ||

      inspectHost(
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
       VERIFY EXECUTION INFRASTRUCTURE
       ====================================== */

    await preflight(
      image,
      stop.signal
    );

    db = database();

    /* ======================================
       CONTROLLED PRIVATE RUNTIME RECYCLING
       ====================================== */

    while (
      !stop.signal.aborted &&

      await runPrivate(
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
        "Private website runtime stopped"
      );

      process.exitCode = 1;
    }
  } finally {
    await db?.terminate();
  }
}
