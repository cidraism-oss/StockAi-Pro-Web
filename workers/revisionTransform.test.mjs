import "./testImports.mjs";

import test from "node:test";

import assert from "node:assert/strict";

const {
  revisionTransform: edit
} = await import(
  "../src/lib/revisionTransform.ts"
);

const {
  digest
} = await import(
  "./paidCandidate.mjs"
);

const page = `import { readPage } from "@/server/data";
export default function Page() {
  const page = readPage("/");
  return (<main><h1>{page.title}</h1><p>{page.body}</p></main>);
}`;

const target = source => ({
  page: 1,

  path: "src/app/page.tsx",

  digest: digest(source)
});

const run = (
  source,

  note
) => edit(
  source,

  target(source),

  note
);

const add =
  'Add heading "Hours"';

test(
  "add, replace and remove a literal heading",

  () => {
    const first =
      run(
        page,

        add
      );

    assert.equal(
      first.change.resultDigest,

      digest(first.source)
    );

    const second =
      run(
        first.source,

        'Replace heading "Hours" with "Times"'
      );

    assert.ok(
      second.source.includes(
        '<h2>{"Times"}</h2>'
      )
    );

    const last =
      run(
        second.source,

        'Remove heading "Times"'
      );

    assert.equal(
      last.source.replace(
        /\s/g,

        ""
      ),

      page.replace(
        /\s/g,

        ""
      )
    );
  }
);

test(
  "keep customer text literal",

  () => {
    const {
      source
    } = run(
      page,

      'Append paragraph "<b>{x}</b>"'
    );

    assert.ok(
      source.includes(
        '\\u003cb\\u003e{x}'
      )
    );

    assert.ok(
      !source.includes(
        "<b>"
      )
    );
  }
);

test(
  "reject stale sources and mismatched paths",

  () => {
    assert.throws(
      () =>
        edit(
          page + " ",

          target(page),

          add
        ),

      /Target mismatch/
    );

    assert.throws(
      () =>
        edit(
          page,

          {
            ...target(page),

            page: 2
          },

          add
        ),

      /Target mismatch/
    );
  }
);

test(
  "protect dynamic content and reject duplicates",

  () => {
    assert.throws(
      () =>
        run(
          page,

          'Remove paragraph "page.body"'
        ),

      /one literal/
    );

    const {
      source
    } = run(
      page,

      add
    );

    assert.throws(
      () =>
        run(
          source,

          add
        ),

      /Already present/
    );

    const twice =
      source.replace(
        "</main>",

        '<h2>{"Hours"}</h2></main>'
      );

    assert.throws(
      () =>
        run(
          twice,

          'Remove heading "Hours"'
        ),

      /one literal/
    );
  }
);

test(
  "reject unsupported instructions and broken pages",

  () => {
    assert.throws(
      () =>
        run(
          page,

          'Replace heading "Old"'
        ),

      /instruction/
    );

    assert.throws(
      () =>
        run(
          page,

          'Add script "x"'
        ),

      /instruction/
    );

    assert.throws(
      () =>
        run(
          page.slice(0, -1),

          add
        ),

      /Invalid TSX/
    );
  }
);
