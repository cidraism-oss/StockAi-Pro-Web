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

const valid = x =>
  typeof x === "string" &&
  /^[a-f0-9]{64}$/.test(x);

/* ==========================================
   PRODUCTION WEBSITE AUTHOR

# Delivery 51 — Continuous Production Website Hosting

This delivery addresses an important issue in the production hosting engine.

The existing code contained two separate time limits.

| Existing limitation | Previous behaviour |
|---|---|
| Production runtime | Stops after 30 minutes |
| Hosting container | Stops after 35 minutes |

The updated engine prepares a replacement container while the existing website continues serving visitors. Once the replacement is ready, new requests are transferred to it, allowing existing requests to finish.

### Functionality included

- Continuous production hosting.
- Automatic container replacement.
- Automatic retry if replacement startup fails.
- Preservation of existing website authorisation checks.
- Preservation of payment verification.
- Preservation of hosting isolation and resource limits.
- Recovery following hosting failures.
- Existing 30-minute customer demonstrations remain unchanged.

**Two existing files require replacement. No new files.**

I have checked both replacements against their existing versions.

---

## File 1 of 2 — REPLACE EXISTING FILE

`workers/websiteRuntime.mjs`

```javascript
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual as equal } from "node:util";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";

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

const valid = x =>
  typeof x === "string" &&
  /^[a-f0-9]{64}$/.test(x);

/* ==========================================
   PRODUCTION RUNTIME AUTHORISATION
   ========================================== */

async function inspect(
  db,
  tx,
  row,
  image,
  api
) {
  const id = row.id;

  const plan = row.get("plan");

  const t = plan?.target;

  const key = plan?.directory;

  if (
    !t ||
    !key ||
    t.reviewId !== id ||
    t.image !== image ||
    row.get("public") !== false ||
    !valid(t.digest) ||
    !/^brief-[a-f0-9]{64}$/.test(t.job) ||
    !t.owner ||

    t.owner ===
      process.env.CORE_TEST_CUSTOMER_UID ||

    !/^[a-z0-9.-]{1,240}$/.test(t.host) ||

    t.sourcePath !==
      "coreWebsiteProductionSources/" + id ||

    plan.routePath !==
      "coreWebsiteRoutes/" + t.host ||

    plan.deploymentPath !==
      "coreWebsiteDeployments/" + id ||

    plan.containerName !==
      "stockai-web-" + id ||

    !equal(plan.isolation, {
      network: "none",
      readOnly: true,
      privileged: false,
      user: "1000:1000"
    }) ||

    key.product !==
      hash("website-demo-v1:" + t.job) ||

    !/^package-v1-[a-f0-9]{64}$/.test(
      key.pack
    ) ||

    key.release !== hash(key.pack)
  ) {
    throw Error("Invalid runtime plan");
  }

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
    throw Error("Purchase unavailable");
  }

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
    db.doc(plan.routePath),

    db.doc(plan.deploymentPath),

    db.doc(
      "coreWebsiteDomains/" + id
    ),

    db.doc(
      "coreWebsiteHostnames/" + t.host
    ),

    db.doc(t.sourcePath),

    db.doc(
      "coreProductLinks/" + key.product
    ),

    db.doc(
      "coreWebsitePayments/" + t.job
    ),

    db.doc(
      "coreWebsiteReviews/" + id
    ),

    db.doc("settings/platform"),

    db.doc("settings/coreEngines")
  );

  const d = deployment.data();

  const s = d?.spec;

  const input = source.data();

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

    route.get("state") !== "awaiting_runtime" ||

    route.get("public") !== false ||

    route.get("runtimePath") !== row.ref.path ||

    !equal(route.get("target"), t) ||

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
    ].some(k => s[k] !== t[k]) ||

    [domain, claim].some(
      r =>
        r.get("state") !== "verified" ||

        [
          "reviewId",
          "owner",
          "job",
          "project",
          "host",
          "verifiedAt",
          "method",
          "kind"
        ].some(k => r.get(k) !== t[k])
    ) ||

    link.get("paused") !== false ||

    link.get("job") !== t.job ||

    link.get("version") !==
      key.expectedKeyVersion ||

    link.get("permission") !== "directory" ||

    !input ||

    input.status !== "converted_checks_passed" ||

    input.reason !== "passed" ||

    input.format !== "production-source-v1" ||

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
    ].some(k => input[k] !== s[k])
  ) {
    throw Error(
      "Runtime authorisation changed"
    );
  }

  return {
    plan,
    input,
    source: source.ref
  };
}

/* ==========================================
   CONTINUOUS PRODUCTION WEBSITE HOST
   ========================================== */

export async function continuousHost(
  image,
  snapshot,
  signal,
  launch = startDemo
) {
  const stop = new AbortController();

  const active = AbortSignal.any([
    signal,
    stop.signal
  ]);

  let current;

  let timer;

  let closed = false;

  /* ========================================
     START VERIFIED HOSTING CONTAINER
     ======================================== */

  async function start() {
    const started = Date.now();

    const host = await launch(
      image,
      snapshot,
      active
    );

    if (
      active.aborted ||
      host.closed
    ) {
      host.close();

      throw Error(
        "Website startup cancelled"
      );
    }

    return {
      host,
      started,
      requests: 0
    };
  }

  /* ========================================
     CONTROLLED HOST SHUTDOWN
     ======================================== */

  function close() {
    if (closed) {
      return;
    }

    closed = true;

    clearTimeout(timer);

    signal.removeEventListener(
      "abort",
      close
    );

    stop.abort();

    current?.host.close();
  }

  /* ========================================
     SCHEDULE CONTAINER REPLACEMENT
     ======================================== */

  function schedule() {
    const delay =
      25 * 60000 +
      Math.floor(
        Math.random() * 120000
      );

    timer = setTimeout(
      rotate,

      Math.max(
        1,

        current.started +
          delay -
          Date.now()
      )
    );
  }

  /* ========================================
     PREPARE REPLACEMENT WHILE CURRENT
     WEBSITE CONTINUES SERVING VISITORS
     ======================================== */

  async function rotate() {
    if (active.aborted) {
      return;
    }

    let replacement;

    try {
      replacement = await start();
    } catch {
      if (!active.aborted) {
        console.error(
          "Website replacement startup failed"
        );

        timer = setTimeout(
          rotate,
          30000
        );
      }

      return;
    }

    if (active.aborted) {
      replacement.host.close();

      return;
    }

    const old = current;

    current = replacement;

    schedule();

    if (!old.requests) {
      old.host.close();
    }
  }

  /* ========================================
     ACTIVATE CONTINUOUS WEBSITE HOST
     ======================================== */

  try {
    current = await start();

    signal.throwIfAborted();

    signal.addEventListener(
      "abort",
      close,
      {
        once: true
      }
    );

    schedule();

    return {
      close,

      get closed() {
        return (
          closed ||
          current.host.closed
        );
      },

      async page(path) {
        active.throwIfAborted();

        const slot = current;

        slot.requests++;

        try {
          return await slot.host.page(
            path
          );
        } finally {
          slot.requests--;

          if (
            slot !== current &&
            !slot.requests
          ) {
            slot.host.close();
          }
        }
      }
    };
  } catch (error) {
    close();

    throw error;
  }
}

/* ==========================================
   PRIVATE PRODUCTION RUNTIME
   ========================================== */

export async function runPrivate(
  db,
  id,
  image,
  signal,
  api,
  launch = continuousHost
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
     CLAIM WEBSITE HOSTING SESSION
     ======================================== */

  const claim = await db.runTransaction(
    async tx => {
      const row = await tx.get(ref);

      const state = row.get("state");

      if (
        ![
          "queued",
          "starting",
          "private_running"
        ].includes(state) ||

        (
          state !== "queued" &&
          !(row.get("leaseUntil") <= Date.now())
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

      const attempts = row.get("attempts");

      if (
        !Number.isSafeInteger(attempts) ||
        attempts < 0 ||
        attempts >= 3
      ) {
        tx.update(ref, {
          state: "held",

          leaseUntil: 0,

          token: null
        });

        return null;
      }

      const until =
        Date.now() + 240000;

      tx.update(ref, {
        state: "starting",

        token,

        leaseUntil: until,

        attempts: attempts + 1
      });

      return {
        ...auth,

        until,

        attempt: attempts + 1
      };
    }
  );

  if (!claim) {
    return false;
  }

  let host;

  let timer;

  let healthySince;

  const stop = new AbortController();

  const active = AbortSignal.any([
    signal,
    stop.signal
  ]);

  /* ========================================
     HOSTING LEASE PROTECTION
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
    /* ======================================
       LOAD APPROVED WEBSITE SOURCE
       ====================================== */

    const {
      input,
      source
    } = claim;

    const chunks = await db.getAll(
      ...Array.from(
        {
          length: input.count
        },

        (_, i) =>
          source
            .collection("chunks")
            .doc(String(i))
      )
    );

    const parts = chunks.map(
      c => c.get("data")
    );

    const entries = verifySource(
      input,
      parts,
      true
    );

    const bytes = Buffer.concat(parts);

    const files = new Map();

    let offset = 0;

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
       START CONTINUOUS PRODUCTION HOST
       ====================================== */

    host = await launch(
      image,

      {
        base: input.base,

        digest: input.digest,

        files
      },

      active
    );

    /* ======================================
       CONTINUOUS HEALTH MONITORING
       ====================================== */

    while (!signal.aborted) {
      active.throwIfAborted();

      const page = await host.page("/");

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

      const until = await db.runTransaction(
        async tx => {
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
            throw Error("Lease lost");
          }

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

          const stable =
            healthySince !== undefined &&

            now - healthySince >= 1800000;

          tx.update(ref, {
            state: "private_running",

            heartbeat: now,

            leaseUntil: now + 90000,

            attempts:
              stable
                ? 0
                : claim.attempt
          });

          return now + 90000;
        }
      );

      healthySince ??= Date.now();

      arm(until);

      await sleep(
        30000,

        undefined,

        {
          signal: active
        }
      );
    }
  } finally {
    /* ======================================
       RELEASE HOSTING SESSION
       ====================================== */

    clearTimeout(timer);

    stop.abort();

    host?.close();

    await db.runTransaction(
      async tx => {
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

        const stable =
          healthySince !== undefined &&

          Date.now() - healthySince >=
            1800000;

        const attempts =
          signal.aborted
            ? 0
            : stable
              ? 1
              : claim.attempt;

        tx.update(ref, {
          state:
            attempts >= 3
              ? "held"
              : "queued",

          attempts,

          token: null,

          leaseUntil: 0,

          stoppedAt: Date.now()
        });
      }
    );
  }

  return true;
}

/* ==========================================
   DIRECT PRODUCTION RUNTIME EXECUTION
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
      throw Error("Unverified host");
    }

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
          signal: stop.signal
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
