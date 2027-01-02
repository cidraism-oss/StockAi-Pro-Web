import "./testImports.mjs";

import test from "node:test";

import assert from "node:assert/strict";

const {
  revisionBrief
} = await import(
  "../src/lib/revisionContract.ts"
);

const {
  revisionPolicy
} = await import(
  "../src/lib/revisionPolicy.ts"
);

const {
  revisionTransition
} = await import(
  "../src/lib/revisionLifecycle.ts"
);

const {
  eligibleForRevisionPlanning: eligible
} = await import(
  "../src/lib/revisionEligibility.ts"
);

const brief = {
  pages: [1],

  note: "Update the opening hours"
};

const file = {
  path: "src/app/page.tsx",

  digest: "a".repeat(64)
};

test(
  "reject invalid pages and notes",

  () => {
    for (
      const pages of [
        [],
        [1, 1],
        [0],
        [101],
        [1.5],
        ["1"],
        Array(2)
      ]
    ) {
      assert.throws(
        () =>
          revisionBrief({
            ...brief,
            pages
          })
      );
    }

    for (
      const note of [
        " ",
        null,
        "a".repeat(601)
      ]
    ) {
      assert.throws(
        () =>
          revisionBrief({
            ...brief,
            note
          })
      );
    }
  }
);

test(
  "require a unique matching source",

  () => {
    assert.deepEqual(
      revisionPolicy(
        brief,
        [file]
      ).targets,

      [
        {
          page: 1,
          ...file
        }
      ]
    );

    for (
      const files of [
        [],

        [
          file,
          file
        ],

        [
          {
            ...file,

            digest: "bad"
          }
        ]
      ]
    ) {
      assert.equal(
        revisionPolicy(
          brief,
          files
        ).state,

        "review"
      );
    }
  }
);

test(
  "route shared changes to review",

  () => {
    for (
      const note of [
        "Replace header",

        "Change sign-in",

        "Edit site_wide styles"
      ]
    ) {
      const result =
        revisionPolicy(
          {
            ...brief,
            note
          },

          [file]
        );

      assert.equal(
        result.state,

        "review"
      );

      assert.deepEqual(
        result.targets,

        []
      );
    }
  }
);

test(
  "prevent skipped approval and allow recovery",

  () => {
    assert.throws(
      () =>
        revisionTransition(
          "preview",

          "publishing"
        )
    );

    assert.throws(
      () =>
        revisionTransition(
          "failed",

          "live"
        )
    );

    assert.equal(
      revisionTransition(
        "checking",

        "recovering"
      ),

      "recovering"
    );

    assert.equal(
      revisionTransition(
        "recovering",

        "restored"
      ),

      "restored"
    );
  }
);

test(
  "require matching paid request before planning",

  () => {
    const id = {
      owner: "u",

      project: "p",

      job: "j",

      key: "k"
    };

    const row = {
      ...id,

      state: "paid",

      paymentStatus: "verified",

      executionAuthorised: false
    };

    assert.equal(
      eligible(
        id,
        row
      ),

      true
    );

    assert.equal(
      eligible(
        id,
        null
      ),

      false
    );

    for (
      const field of Object.keys(id)
    ) {
      assert.equal(
        eligible(
          id,

          {
            ...row,

            [field]: "other"
          }
        ),

        false
      );
    }

    assert.equal(
      eligible(
        id,

        {
          ...row,

          paymentStatus: "pending"
        }
      ),

      false
    );

    assert.equal(
      eligible(
        id,

        {
          ...row,

          executionAuthorised: true
        }
      ),

      false
    );
  }
);
