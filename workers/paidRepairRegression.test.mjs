import test from "node:test";

import assert from "node:assert/strict";

import {
  typeRepair
} from "./paidTypeRepair.mjs";

import {
  checkRepair
} from "./paidRepairCheck.mjs";

import {
  digest,

  unpack
} from "./paidCandidate.mjs";

import {
  previewPackage,

  reviewId
} from "./paidPreviewPackage.mjs";

const path =
  "src/app/page-2/page.tsx";

const base =
  "source-v1-" +

  "a".repeat(64);

const targets = [
  {
    path
  }
];

const issue = {
  path,

  line: 2,

  code: "TS2304"
};

const files = body =>
  new Map([
    [
      path,

      'import type { FC } from "react";\n' +
      body
    ],

    [
      "src/app/layout.tsx",

      "export default function Layout() { return null; }"
    ]
  ]);

const original =
  files(
    "type Props = ButtonHTMLAttributes<HTMLButtonElement>;"
  );

const signal =
  new AbortController().signal;

test(
  "repair a generic React type and preserve other files",

  () => {
    const fix =
      typeRepair(
        original,

        targets,

        [issue],

        base
      );

    assert.deepEqual(
      fix.patch.types,

      [
        "ButtonHTMLAttributes"
      ]
    );

    assert.equal(
      fix.files.get(path),

      'import type { ButtonHTMLAttributes } from "react";\n' +

      original.get(path)
    );

    assert.equal(
      fix.files.get(
        "src/app/layout.tsx"
      ),

      original.get(
        "src/app/layout.tsx"
      )
    );
  }
);

test(
  "support namespace and named imports in one patch",

  () => {
    const input =
      files(
        "type A = React.ReactNode;\ntype B = CSSProperties;"
      );

    const fix =
      typeRepair(
        input,

        targets,

        [
          {
            ...issue,

            code: "TS2503"
          },

          {
            ...issue,

            line: 3,

            code: "TS2552"
          }
        ],

        base
      );

    assert.deepEqual(
      fix.patch.types,

      [
        "CSSProperties",

        "React"
      ]
    );

    assert.ok(
      fix.files
        .get(path)
        .startsWith(
          'import type * as React from "react";'
        )
    );
  }
);

test(
  "reject comments, strings, values, ambiguous types and wrong targets",

  () => {
    for (
      const body of [
        "// children: ReactNode",

        'const label = "style: CSSProperties";',

        "const x = ReactNode;",

        "type A = ReactNode | ReactElement;",

        "type X = Unknown;"
      ]
    ) {
      assert.equal(
        typeRepair(
          files(body),

          targets,

          [issue],

          base
        ),

        null
      );
    }

    assert.equal(
      typeRepair(
        original,

        [],

        [issue],

        base
      ),

      null
    );

    assert.equal(
      typeRepair(
        original,

        targets,

        [
          issue,

          {
            ...issue,

            path: "other"
          }
        ],

        base
      ),

      null
    );
  }
);

test(
  "reject runner mutation even with matching reported digest",

  async () => {
    const result =
      await checkRepair(
        original,

        targets,

        [issue],

        base,

        async job => {
          job.files.set(
            path,

            "changed"
          );

          return {
            digest:
              job.digest,

            passed:
              true,

            errors:
              []
          };
        },

        signal
      );

    assert.equal(
      result.state,

      "checks_failed"
    );

    assert.equal(
      result.repair.passed,

      false
    );
  }
);

test(
  "reproduce the reviewed package and reject a changed issue",

  async () => {
    const outcome =
      await checkRepair(
        original,

        targets,

        [issue],

        base,

        async job => ({
          digest:
            job.digest,

          passed:
            true,

          errors:
            []
        }),

        signal
      );

    const checksum =
      digest([
        base,

        [...original]
      ]);

    const c = {
      ...outcome,

      key: "k",

      base,

      image:
        "b".repeat(64),

      checkedAt:
        123,

      digest:
        checksum,

      checkedDigest:
        checksum,

      executionAuthorised:
        false,

      deploymentAuthorised:
        false
    };

    const id =
      reviewId(c);

    const {
      manifest,

      parts
    } = previewPackage(
      c,

      original,

      targets,

      id
    );

    assert.equal(
      manifest.digest,

      c.repair.candidate
    );

    assert.equal(
      digest(
        unpack(
          manifest,

          parts
        ).get(path)
      ),

      c.repair.replacement
    );

    assert.throws(
      () =>
        previewPackage(
          {
            ...c,

            issues: [
              {
                ...issue,

                line: 9
              }
            ]
          },

          original,

          targets,

          id
        ),

      /Repair changed/
    );
  }
);
