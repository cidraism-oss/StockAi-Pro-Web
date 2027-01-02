import test from "node:test";

import assert from "node:assert/strict";

import {
  readFileSync
} from "node:fs";

import {
  createHash
} from "node:crypto";

import ts from "typescript";

import {
  orderedPlan,

  orderedDraft
} from "../src/lib/paidRecords.ts";

import * as edits from "../src/lib/paidTextEdit.ts";

import {
  verifySource
} from "../src/lib/releaseSource.mjs";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   REVISION ASSEMBLY REGRESSION TESTS
   ========================================== */

const digest = x =>
  createHash("sha256")
    .update(
      JSON.stringify(x)
    )
    .digest("hex");

/* ==========================================
   LOAD TYPESCRIPT ASSEMBLY SERVICE
   ========================================== */

const src = readFileSync(
  new URL(
    "../src/lib/assemblePaidRevision.ts",

    import.meta.url
  ),

  "utf8"
);

const js = ts.transpileModule(
  src,

  {
    compilerOptions: {
      module:
        ts.ModuleKind.CommonJS,

      target:
        ts.ScriptTarget.ES2022,

      esModuleInterop:
        true
    }
  }
).outputText;

const out = {};

new Function(
  "exports",

  "require",

  js
)(
  out,

  k =>
    ({
      typescript:
        ts,

      "./knowledgePrivacy": {
        digest
      },

      "./paidTextEdit":
        edits,

      "./releaseSource.mjs": {
        verifySource
      }
    })[k]
);

/* ==========================================
   PREPARE TEST WEBSITE SOURCE
   ========================================== */

const path =
  "src/app/page.tsx";

const text =
  "export default function Page(){return (<main>Hi</main>);}";

const target = {
  page:
    1,

  path,

  digest:
    digest(text)
};

const edit = {
  kind:
    "heading",

  text:
    "Welcome"
};

const change = {
  ...target,

  resultDigest:
    digest(
      edits.appendText(
        text,

        edit.kind,

        edit.text
      )
    )
};

const draft = {
  key:
    "k",

  planDigest:
    "p",

  method:
    "local",

  edit,

  changes:
    [change],

  state:
    "pending_checks",

  executionAuthorised:
    false,

  deploymentAuthorised:
    false
};

/* ==========================================
   SIMULATE DATABASE FIELD REORDERING
   ========================================== */

const reverse = x =>
  Array.isArray(x)

    ? x.map(reverse)

    : x && typeof x === "object"

      ? Object.fromEntries(
          Object.entries(x)
            .reverse()
            .map(
              ([k, v]) => [
                k,

                reverse(v)
              ]
            )
        )

      : x;

/* ==========================================
   TEST CONSISTENT DEVELOPMENT RECORDS
   ========================================== */

test(
  "Storage order does not change plan or draft hashes",

  () => {
    const plan = {
      owner:
        "u",

      project:
        "p",

      state:
        "scoped",

      targets:
        [target],

      executionAuthorised:
        false
    };

    assert.equal(
      digest(
        orderedPlan(
          reverse(plan)
        )
      ),

      digest(plan)
    );

    assert.equal(
      digest(
        orderedDraft(
          reverse(draft)
        )
      ),

      digest(draft)
    );
  }
);

/* ==========================================
   TEST COMPLETE REVISION ASSEMBLY
   ========================================== */

test(
  "Build a separate verified candidate and reject altered content",

  () => {
    const files = new Map([
      [
        path,

        text
      ],

      [
        "src/app/layout.tsx",

        "unchanged"
      ]
    ]);

    const build = d =>
      out.assemblePages(
        files,

        [target],

        d,

        'Add heading "Welcome"',

        "source-v1-" +
          "a".repeat(64)
      );

    const {
      manifest,

      parts
    } = build(draft);

    /* VERIFY ORIGINAL SOURCE PRESERVATION */

    assert.equal(
      files.get(path),

      text
    );

    /* VERIFY UNAFFECTED FILE PRESERVATION */

    assert.equal(
      manifest.entries[1].digest,

      digest("unchanged")
    );

    /* REJECT ALTERED RESULT FINGERPRINT */

    assert.throws(
      () =>
        build({
          ...draft,

          changes: [
            {
              ...change,

              resultDigest:
                "bad"
            }
          ]
        })
    );

    /* REJECT ALTERED CUSTOMER TEXT */

    assert.throws(
      () =>
        build({
          ...draft,

          edit: {
            ...edit,

            text:
              "Other"
          }
        })
    );

    /* SIMULATE DAMAGED SOURCE PACKAGE */

    parts[0][0] ^= 1;

    assert.throws(
      () =>
        verifySource(
          manifest,

          parts,

          true
        )
    );
  }
);
