import test from "node:test";

import assert from "node:assert/strict";

import {
  localEdit,
  quotedText,
  appendText
} from "../src/lib/paidTextEdit.ts";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   INTERNAL REVISION GENERATION TESTS
   ========================================== */

const page =
  "export default function Page(){return (<main><p>Existing</p></main>);}";

/* ==========================================
   TEST INTERNAL SOURCE MODIFICATION
   ========================================== */

test(
  "Local edits preserve existing markup",

  () => {
    /* VALIDATE INTERNAL INSTRUCTION */

    assert.deepEqual(
      localEdit(
        'Add heading "Welcome"'
      ),

      {
        kind:
          "heading",

        text:
          "Welcome"
      }
    );

    /* GENERATE MODIFIED WEBSITE PAGE */

    const result = appendText(
      page,

      "heading",

      "Welcome"
    );

    /* PRESERVE EXISTING CUSTOMER CONTENT */

    assert.ok(
      result.includes(
        '<p>Existing</p><h2>{"Welcome"}</h2>'
      )
    );

    /* PREVENT DUPLICATE CONTENT */

    assert.throws(
      () =>
        appendText(
          result,

          "heading",

          "Welcome"
        )
    );
  }
);

/* ==========================================
   TEST UNSUPPORTED REQUESTS
   ========================================== */

test(
  "Reject ambiguous edits and unexpected templates",

  () => {
    /* UNSUPPORTED FULL PAGE REPLACEMENT */

    assert.equal(
      localEdit(
        "Replace the entire page"
      ),

      null
    );

    /* MULTIPLE AMBIGUOUS TEXT VALUES */

    assert.equal(
      quotedText(
        'Add "One" and "Two"'
      ),

      ""
    );

    /* UNSUPPORTED ELEMENT TYPE */

    assert.throws(
      () =>
        appendText(
          page,

          "script",

          "text"
        )
    );

    /* MULTIPLE PAGE STRUCTURES */

    assert.throws(
      () =>
        appendText(
          page + page,

          "heading",

          "text"
        )
    );
  }
);

/* ==========================================
   TEST CUSTOMER TEXT HANDLING
   ========================================== */

test(
  "Customer markup stays literal",

  () => {
    const out = appendText(
      page,

      "paragraph",

      "<b>Sale</b> $&"
    );

    assert.ok(
      !out.includes("<b>")
    );

    assert.ok(
      out.includes("$&")
    );
  }
);
