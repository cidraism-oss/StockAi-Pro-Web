import test from "node:test";

import assert from "node:assert/strict";

import {
  loadService
} from "./startWebsite.mjs";

await loadService();

const {
  recover,
  delay
} = await import(
  "../src/lib/coreRecovery.ts"
);

const {
  runWebsiteJob
} = await import(
  "./websiteWorker.ts"
);

function fixture(
  changes = {},
  task = {}
) {
  const job = {
    engine: "website",

    status: "running",

    token: "worker-1",

    scope: {
      delivery: "demo",

      mode: "test",

      quoteId: "demo-1",

      assistant: true,

      voice: true
    },

    attempts: 1,

    updated: Date.now() - 200000,

    progress: 25,

    tokens: 100,

    costCents: 5,

    workflow: {
      version: 1,

      index: 2,

      receipts: {
        plan: "p",

        design: "d"
      }
    },

    ...changes
  };

  const root =
    "coreBuildJobs/demo-1";

  const flags = {
    core: true,

    website: true
  };

  const data = new Map([
    [
      root,
      job
    ],

    [
      "settings/coreEngines",
      flags
    ],

    [
      root + "/tasks/generate",
      task
    ]
  ]);

  const doc = path => ({
    path,

    collection: name =>
      collection(
        path + "/" + name
      )
  });

  const filters = [];

  const collection = path => ({
    doc: id =>
      doc(
        path + "/" + id
      ),

    where(...args) {
      filters.push(args);

      return this;
    },

    orderBy() {
      return this;
    },

    limit() {
      return this;
    }
  });

  const snapshot = ref => ({
    ref,

    id: ref.path
      .split("/")
      .at(-1),

    data: () =>
      data.get(ref.path),

    get: key =>
      key.split(".").reduce(
        (value, field) =>
          value?.[field],

        data.get(ref.path)
      )
  });

  const db = {
    doc,

    collection,

    runTransaction: fn =>
      fn({
        get: ref =>
          ref.path
            ? snapshot(ref)
            : {
                docs: [
                  snapshot(
                    doc(root)
                  )
                ]
              },

        update: (ref, patch) =>
          Object.assign(
            data.get(ref.path),

            patch
          ),

        create(ref, value) {
          assert.equal(
            data.has(ref.path),

            false
          );

          data.set(
            ref.path,

            value
          );
        }
      })
  };

  const claim = () =>
    runWebsiteJob(
      db,

      "test",

      "a".repeat(64),

      () => ({})
    );

  return {
    job,

    task,

    flags,

    filters,

    claim,

    run: () =>
      recover(
        db,

        "demo-1"
      )
  };
}

test(
  "paused engine and incomplete registration cannot claim work",

  async () => {
    const f = fixture({
      status: "queued",

      token: null
    });

    f.flags.website = false;

    assert.equal(
      (await f.claim()).state,

      "disabled"
    );

    f.flags.website = true;

    assert.equal(
      (await f.claim()).state,

      "unconfigured"
    );

    assert.equal(
      f.job.token,

      null
    );

    assert.equal(
      f.job.attempts,

      1
    );

    assert.deepEqual(
      f.filters.slice(-4),

      [
        [
          "engine",
          "==",
          "website"
        ],

        [
          "scope.delivery",
          "==",
          "demo"
        ],

        [
          "scope.mode",
          "==",
          "test"
        ],

        [
          "status",
          "==",
          "queued"
        ]
      ]
    );
  }
);

test(
  "a queued job with an existing token is held",

  async () => {
    const f = fixture({
      status: "queued"
    });

    assert.equal(
      (await f.claim()).state,

      "held"
    );

    assert.equal(
      f.job.status,

      "held"
    );
  }
);

test(
  "fresh, completed and non-demo builds stay untouched",

  async () => {
    for (
      const patch of [
        {
          updated: Date.now()
        },

        {
          status: "completed",

          token: null
        },

        {
          scope: {
            delivery: "live"
          }
        }
      ]
    ) {
      const f = fixture(patch);

      const before =
        structuredClone(f.job);

      assert.equal(
        await f.run(),

        "skip"
      );

      assert.deepEqual(
        f.job,

        before
      );
    }
  }
);

test(
  "between stages, resume once per interruption and preserve receipts",

  async () => {
    const f = fixture();

    const before =
      structuredClone(
        f.job.workflow
      );

    assert.equal(
      await f.run(),

      "queued"
    );

    assert.equal(
      await f.run(),

      "skip"
    );

    assert.equal(
      f.job.token,

      null
    );

    assert.deepEqual(
      f.job.workflow,

      before
    );

    assert.equal(
      f.job.costCents,

      5
    );

    assert.equal(
      f.job.tokens,

      100
    );

    assert.equal(
      await fixture({
        interruptions: 2
      }).run(),

      "review"
    );
  }
);

test(
  "expired active work requires review even after a recent heartbeat",

  async () => {
    const f = fixture(
      {
        updated: Date.now(),

        active: {
          stage: "generate",

          lease: "L",

          deadline:
            Date.now() - 1
        }
      },

      {
        status: "running",

        lease: "L"
      }
    );

    assert.equal(
      await f.run(),

      "review"
    );

    assert.equal(
      f.task.retryable,

      false
    );

    assert.equal(
      f.task.lease,

      null
    );

    assert.equal(
      f.job.status,

      "failed"
    );

    assert.equal(
      f.job.retryAt,

      null
    );

    assert.equal(
      await f.run(),

      "skip"
    );
  }
);

test(
  "only due, repeatable generation failures can resume within the limit",

  async () => {
    assert.deepEqual(
      [1, 2, 3].map(delay),

      [
        60000,

        300000,

        0
      ]
    );

    for (
      const [
        attempts,
        retryable,
        offset,
        expected
      ] of [
        [
          1,
          true,
          60000,
          "skip"
        ],

        [
          1,
          true,
          -1,
          "queued"
        ],

        [
          2,
          true,
          -1,
          "queued"
        ],

        [
          3,
          true,
          -1,
          "review"
        ],

        [
          1,
          false,
          -1,
          "review"
        ]
      ]
    ) {
      const f = fixture(
        {
          status: "failed",

          token: null,

          retryStage: "generate",

          retryAt:
            Date.now() + offset
        },

        {
          status: "failed",

          attempts,

          retryable
        }
      );

      assert.equal(
        await f.run(),

        expected
      );

      assert.equal(
        await f.run(),

        "skip"
      );
    }
  }
);
