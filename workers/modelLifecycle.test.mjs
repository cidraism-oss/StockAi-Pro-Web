import test from "node:test";

import assert from "node:assert/strict";

import {
  scenarios,
  checker
} from "./coreLearning.mjs";

const {
  digest
} = await import(
  "../src/lib/knowledgePrivacy.ts"
);

const {
  suite,
  configured,
  manageModel
} = await import(
  "../src/lib/modelRegistry.ts"
);

const {
  runTraining
} = await import(
  "../src/lib/modelTraining.ts"
);

const {
  layoutSample
} = await import(
  "../src/lib/trainingDataset.ts"
);

const {
  evaluateModel
} = await import(
  "../src/lib/modelEvaluation.ts"
);

function setup(t) {
  const env = {
    STOCKAI_OWNER_UID:
      "demo-owner",

    WEBSITE_LOCAL_AI_URL:
      "https://example.org",

    WEBSITE_LOCAL_AI_MODEL:
      "demo",

    WEBSITE_LOCAL_AI_TOKEN:
      "demo-token"
  };

  for (
    const [k, v] of Object.entries(env)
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

  const rows = new Map();

  const doc = id => ({
    id,

    get: async () => snap(id),

    collection: c => ({
      doc: n =>
        doc(id + "/" + c + "/" + n)
    })
  });

  const snap = id => ({
    exists: rows.has(id),

    get: k =>
      k.split(".").reduce(
        (o, p) => o?.[p],

        rows.get(id)
      )
  });

  const tx = {
    get: r =>
      snap(r.id),

    create: (r, v) => {
      assert.ok(
        !rows.has(r.id)
      );

      rows.set(
        r.id,
        v
      );
    },

    update: (r, v) =>
      Object.assign(
        rows.get(r.id),
        v
      )
  };

  const db = {
    doc,

    runTransaction:
      f => f(tx)
  };

  return {
    rows,

    db,

    id: configured().id,

    uid: env.STOCKAI_OWNER_UID
  };
}

test(
  "Owner registration, stale approvals and retirement",

  async t => {
    const {
      rows,
      db,
      id,
      uid
    } = setup(t);

    await assert.rejects(
      manageModel(
        db,
        "other",
        id,
        0,
        "register"
      )
    );

    await manageModel(
      db,
      uid,
      id,
      0,
      "register"
    );

    await assert.rejects(
      manageModel(
        db,
        uid,
        id,
        1,
        "approve"
      )
    );

    const row = rows.get(
      "websiteModels/" + id
    );

    Object.assign(
      row,

      {
        status: "evaluated",

        evaluation: {
          passed: true,

          suite,

          at:
            Date.now() - 90000000
        }
      }
    );

    await assert.rejects(
      manageModel(
        db,
        uid,
        id,
        1,
        "approve"
      )
    );

    row.evaluation.at =
      Date.now();

    await manageModel(
      db,
      uid,
      id,
      1,
      "approve"
    );

    await assert.rejects(
      manageModel(
        db,
        uid,
        id,
        1,
        "retire"
      )
    );

    await manageModel(
      db,
      uid,
      id,
      2,
      "retire"
    );

    assert.equal(
      row.status,
      "retired"
    );
  }
);

test(
  "Ten synthetic cases pass through both receipt checks",

  async t => {
    const {
      db,
      id,
      uid
    } = setup(t);

    await manageModel(
      db,
      uid,
      id,
      0,
      "register"
    );

    const cases = scenarios();

    const signal =
      new AbortController().signal;

    const expected = new Map(
      cases.map(c => {
        const path =
          JSON.parse(
            c.input
          ).file.path;

        return [
          path,

          c.files.get(path)
        ];
      })
    );

    assert.equal(
      expected.size,
      10
    );

    t.mock.method(
      globalThis,

      "fetch",

      async (_, options) => {
        const path =
          JSON.parse(
            options.body
          ).input.file.path;

        return Response.json({
          model: "demo",

          path,

          source:
            expected.get(path)
        });
      }
    );

    const make =
      (_, base) =>
        async r => {
          assert.equal(
            r.digest,

            digest([
              base,
              [...r.files]
            ])
          );

          return {
            digest: r.digest,

            passed: true,

            errors: []
          };
        };

    const result =
      await evaluateModel(
        db,

        uid,

        id,

        cases,

        checker(
          id,
          "test",
          make
        ),

        signal
      );

    assert.equal(
      result.successes,
      10
    );

    assert.equal(
      result.passed,
      true
    );

    const files =
      cases[0].files;

    const bad = checker(
      id,

      "test",

      () =>
        async () => ({
          digest: "wrong"
        })
    );

    await assert.rejects(
      bad({
        files,

        digest: digest([
          suite,

          id,

          [...files]
        ]),

        signal
      }),

      /mismatch/
    );
  }
);

test(
  "Training samples strip attributes and customer content",

  () => {
    const sample = layoutSample(
      '<main title="private"><section><p>Customer</p></section></main>'
    );

    assert.equal(
      sample.structure,

      "<main><section><p></p></section></main>"
    );
  }
);

test(
  "A stopped training worker cannot claim a job",

  async () => {
    const stop =
      new AbortController();

    stop.abort();

    await assert.rejects(
      runTraining(
        {},

        "a".repeat(64),

        stop.signal
      ),

      {
        name: "AbortError"
      }
    );
  }
);
