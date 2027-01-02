import "./testImports.mjs";

import {
  registerHooks
} from "node:module";

import test from "node:test";

import assert from "node:assert/strict";

const hook = registerHooks({
  resolve(
    name,
    context,
    next
  ) {
    return name === "server-only"

      ? {
          shortCircuit: true,

          url: "data:text/javascript,export{}"
        }

      : next(
          name,
          context
        );
  }
});

const {
  recordRevisionOutcome: record
} = await import(
  "../src/lib/revisionOutcome.ts"
);

const {
  rankedPatterns: rank
} = await import(
  "../src/lib/revisionPatternRanking.ts"
);

const {
  reviewRevisionPattern: review
} = await import(
  "../src/lib/revisionPatternReview.ts"
);

hook.deregister();

const previous =
  process.env.STOCKAI_OWNER_UID;

process.env.STOCKAI_OWNER_UID =
  "owner";

test.after(
  () => {
    if (
      previous === undefined
    ) {
      delete process.env.STOCKAI_OWNER_UID;

    } else {
      process.env.STOCKAI_OWNER_UID =
        previous;
    }
  }
);

function fixture() {
  const rows =
    new Map();

  const ref = path => ({
    path,

    collection: name => ({
      doc: id =>
        ref(
          path + "/" + name + "/" + id
        )
    })
  });

  const get = r => ({
    data: () =>
      rows.get(r.path)
  });

  const update = (
    r,
    data
  ) => rows.set(
    r.path,

    {
      ...rows.get(r.path),

      ...data
    }
  );

  const tx = {
    get,

    update,

    set: update,

    create(
      r,
      data
    ) {
      assert.ok(
        !rows.has(r.path)
      );

      update(
        r,
        data
      );
    }
  };

  return {
    rows,

    collection:
      ref("").collection,

    getAll:
      (...refs) =>
        refs.map(get),

    runTransaction:
      fn => fn(tx)
  };
}

const scope = {
  owner: "u",

  project: "p",

  mode: "test"
};

const note =
  'Add heading "Private wording"';

const key =
  "add-heading";

test(
  "deduplicate attempts and omit customer text",

  async () => {
    const db =
      fixture();

    assert.equal(
      await record(
        db,
        scope,
        "a",
        note,
        "verified"
      ),

      true
    );

    assert.equal(
      await record(
        db,
        scope,
        "a",
        note,
        "verified"
      ),

      false
    );

    await assert.rejects(
      record(
        db,
        scope,
        "a",
        note,
        "failed"
      ),

      /Conflicting/
    );

    assert.ok(
      !JSON.stringify(
        [...db.rows]
      ).includes(
        "Private wording"
      )
    );

    assert.deepEqual(
      await rank(
        db,
        scope
      ),

      []
    );
  }
);

test(
  "restrict reviews and isolate projects and modes",

  async () => {
    const db =
      fixture();

    await record(
      db,
      scope,
      "a",
      note,
      "verified"
    );

    await assert.rejects(
      review(
        db,
        scope,
        "",
        key,
        1,
        true
      ),

      /denied/
    );

    await assert.rejects(
      review(
        db,
        scope,
        "owner",
        key,
        0,
        true
      ),

      /Refresh/
    );

    await review(
      db,
      scope,
      "owner",
      key,
      1,
      true
    );

    assert.equal(
      (
        await rank(
          db,
          scope
        )
      )[0].key,

      key
    );

    for (
      const change of [
        {
          mode: "live"
        },

        {
          project: "q"
        },

        {
          owner: "v"
        }
      ]
    ) {
      assert.deepEqual(
        await rank(
          db,

          {
            ...scope,

            ...change
          }
        ),

        []
      );
    }
  }
);

test(
  "rank stronger patterns first and suspend after rollback",

  async () => {
    const db =
      fixture();

    await record(
      db,
      scope,
      "a",
      note,
      "verified"
    );

    await record(
      db,
      scope,
      "b",
      note,
      "verified"
    );

    await record(
      db,
      scope,
      "c",
      'Append paragraph "Hi"',
      "verified"
    );

    await review(
      db,
      scope,
      "owner",
      key,
      2,
      true
    );

    await review(
      db,
      scope,
      "owner",
      "add-paragraph",
      1,
      true
    );

    assert.deepEqual(
      (
        await rank(
          db,
          scope
        )
      ).map(
        r => r.key
      ),

      [
        key,

        "add-paragraph"
      ]
    );

    await record(
      db,
      scope,
      "d",
      note,
      "restored"
    );

    assert.deepEqual(
      (
        await rank(
          db,
          scope
        )
      ).map(
        r => r.key
      ),

      [
        "add-paragraph"
      ]
    );
  }
);
