import test from "node:test";

import assert from "node:assert/strict";

import {
  readFileSync
} from "node:fs";

import ts from "typescript";

import {
  poolFor
} from "./workerAgent.mjs";

const {
  heartbeat
} = await import(
  "../src/lib/workerCapacity.ts"
);

const {
  fingerprint
} = await import(
  "../src/lib/uploadShield.ts"
);

const {
  binding
} = await import(
  "../src/lib/infrastructureSecrets.ts"
);

const key = {
  id: "worker-01",

  image: "a".repeat(64),

  mode: "test",

  secret: "b".repeat(64)
};

function fixture(t) {
  for (
    const [k, v] of Object.entries({
      WEBSITE_POOL_URL:
        "https://example.org",

      WEBSITE_POOL_TOKEN:
        "test"
    })
  ) {
    const old = process.env[k];

    process.env[k] = v;

    t.after(() => {
      if (old === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = old;
      }
    });
  }

  const job = {
    status: "queued",

    attempts: 0,

    engine: "website",

    scope: {
      quoteId: "job",

      delivery: "demo",

      mode: "test",

      assistant: true,

      voice: true
    }
  };

  const worker = {
    id: key.id,

    image: key.image,

    mode: key.mode,

    proof:
      fingerprint(key.secret),

    state: "ready",

    version: 1,

    capacity: 1,

    seen: Date.now(),

    slots: [],

    limit: 1
  };

  const flags = {
    website: true,

    core: true,

    websiteWorkerPool: true
  };

  const rows = new Map([
    [
      "settings/coreEngines",
      flags
    ],

    [
      "websiteWorkers/" + key.id,
      worker
    ],

    [
      "websiteInfrastructureChecks/workers",

      {
        passed: true,

        key: binding("workers")
      }
    ],

    [
      "coreBuildJobs/job",
      job
    ]
  ]);

  const doc = path => ({
    path,

    id:
      path.split("/").pop()
  });

  const snap = ref => {
    const value =
      structuredClone(
        rows.get(ref.path)
      );

    return {
      id: ref.id,

      exists: !!value,

      ref,

      data: () => value,

      get: k =>
        k.split(".").reduce(
          (a, b) => a?.[b],

          value
        ),

      updateTime: {
        v: JSON.stringify(value),

        isEqual: x =>
          x.v ===
            JSON.stringify(value)
      }
    };
  };

  const current = () =>
    snap(
      doc("coreBuildJobs/job")
    );

  const queue = {
    where: () => queue,

    limit: () => queue,

    orderBy: () => queue
  };

  const tx = {
    get: r =>
      r === queue
        ? {
            docs:
              job.status === "queued"
                ? [current()]
                : []
          }
        : snap(r),

    getAll: (...refs) =>
      refs.map(snap),

    update: (r, v) =>
      Object.assign(
        rows.get(r.path),
        v
      )
  };

  const db = {
    doc,

    collection: () => queue,

    runTransaction: f => f(tx)
  };

  return {
    job,

    worker,

    flags,

    current,

    tx,

    db,

    pool: poolFor(db, key)
  };
}

test(
  "Stale snapshots, wrong environment and excess claims are rejected",

  async t => {
    const {
      pool,
      tx,
      job,
      current,
      worker,
      db
    } = fixture(t);

    const old = current();

    job.attempts++;

    assert.equal(
      await pool.claim(
        tx,
        old,
        "token"
      ),

      false
    );

    await assert.rejects(
      heartbeat(
        db,

        {
          ...key,

          mode: "live"
        },

        1
      )
    );

    assert.equal(
      await pool.claim(
        tx,
        current(),
        "token"
      ),

      true
    );

    assert.equal(
      worker.slots.length,
      1
    );

    assert.equal(
      await pool.claim(
        tx,
        current(),
        "other"
      ),

      false
    );

    assert.equal(
      await pool.renew(
        "job",
        "other"
      ),

      false
    );

    assert.equal(
      await pool.renew(
        "job",
        "token",
        true
      ),

      false
    );
  }
);

test(
  "Draining permits renewal and expiry waits for core recovery",

  async t => {
    const {
      pool,
      tx,
      job,
      current,
      worker,
      db
    } = fixture(t);

    await pool.claim(
      tx,
      current(),
      "token"
    );

    worker.state = "draining";

    assert.equal(
      await pool.renew(
        "job",
        "token"
      ),

      true
    );

    worker.slots[0].until = 1;

    assert.equal(
      (
        await heartbeat(
          db,
          key,
          1
        )
      ).overdue,

      1
    );

    assert.equal(
      await pool.renew(
        "job",
        "token"
      ),

      false
    );

    job.status = "failed";

    job.token = null;

    assert.equal(
      (
        await heartbeat(
          db,
          key,
          1
        )
      ).active,

      0
    );

    assert.equal(
      (
        await heartbeat(
          db,
          key,
          1
        )
      ).available,

      0
    );
  }
);

function runner(step) {
  const js = ts.transpileModule(
    readFileSync(
      "workers/websiteWorker.ts",
      "utf8"
    ),

    {
      compilerOptions: {
        target:
          ts.ScriptTarget.ES2022,

        module:
          ts.ModuleKind.CommonJS
      }
    }
  ).outputText;

  const out = {};

  const fn = () => {};

  const mocks = {
    randomUUID:
      () => "token",

    enabled:
      f => f.core && f.website,

    validId: Boolean,

    isPreviewJob:
      () => false,

    templatesReady:
      async () => true,

    isolatedHandlers:
      () => ({
        isolation: fn,
        tests: fn
      }),

    runNextTask: step,

    runWebsiteStep: step,

    assembleWebsite: fn,

    localAIProvider:
      () => fn,

    configureGeneration:
      hooks => {
        assert.equal(
          hooks.assemble,
          fn
        );

        assert.equal(
          hooks.local,
          fn
        );
      }
  };

  new Function(
    "exports",

    "require",

    js
  )(
    out,

    () => mocks
  );

  return (
    db,
    pool
  ) =>
    out.runWebsiteJob(
      db,

      "test",

      key.image,

      () => ({
        assistant: fn,

        voice: fn,

        packageDemo: fn
      }),

      pool
    );
}

test(
  "Pool off preserves standalone processing",

  async t => {
    const {
      job,
      flags,
      db,
      pool
    } = fixture(t);

    flags.websiteWorkerPool = false;

    const run = runner(
      async () => ({
        state: "completed",

        stage: "Done",

        progress: 100
      })
    );

    assert.equal(
      (
        await run(db, pool)
      ).state,

      "disabled"
    );

    assert.equal(
      job.status,
      "queued"
    );

    assert.equal(
      (
        await run(db)
      ).state,

      "completed"
    );

    assert.equal(
      job.workerId,
      null
    );
  }
);

test(
  "Lost authorisation prevents a second workflow stage",

  async t => {
    const {
      db,
      pool,
      worker
    } = fixture(t);

    let calls = 0;

    const run = runner(
      async () => {
        calls++;

        worker.state = "revoked";

        return {
          state: "running"
        };
      }
    );

    await assert.rejects(
      run(db, pool),

      /reservation lost/
    );

    assert.equal(
      calls,
      1
    );
  }
);

test(
  "Completed jobs release pooled capacity",

  async t => {
    const {
      db,
      pool,
      worker,
      job
    } = fixture(t);

    const run = runner(
      async () => {
        job.status = "completed";

        job.token = null;

        return {
          state: "completed",

          stage: "Done",

          progress: 100
        };
      }
    );

    assert.equal(
      (
        await run(db, pool)
      ).state,

      "completed"
    );

    assert.equal(
      worker.slots.length,

      0
    );
  }
);
