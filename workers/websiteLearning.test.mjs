import test from "node:test";

import assert from "node:assert/strict";

import {
  loadService
} from "./startWebsite.mjs";

await loadService();

const {
  consent
} = await import(
  "../src/lib/developmentMemory.ts"
);

const {
  library,
  reuse
} = await import(
  "../src/lib/componentLibrary.ts"
);

const {
  compareTemplates
} = await import(
  "../src/lib/templateEvidence.ts"
);

const {
  digest,
  scopeKey
} = await import(
  "../src/lib/knowledgePrivacy.ts"
);

const {
  rankNotes,
  scanNotes
} = await import(
  "../src/lib/memorySearch.ts"
);

const {
  sectorReport
} = await import(
  "../src/lib/sectorMemory.ts"
);

/* ==========================================
   DEVELOPMENT KNOWLEDGE TEST FIXTURES
   ========================================== */

const scope = {
  owner: "a",
  project: "p",
  mode: "live"
};

const doc = data => ({
  exists: true,

  get: path =>
    path.split(".").reduce(
      (v, k) => v?.[k],
      data
    )
});

/* ==========================================
   TEST 01 — CUSTOMER KNOWLEDGE ISOLATION
   ========================================== */

test(
  "knowledge is isolated by owner, project and mode",

  () => {
    for (const change of [
      { owner: "b" },
      { project: "q" },
      { mode: "test" }
    ]) {
      assert.notEqual(
        scopeKey(scope),

        scopeKey({
          ...scope,
          ...change
        })
      );
    }
  }
);

/* ==========================================
   TEST 02 — KNOWLEDGE SHARING PERMISSIONS
   ========================================== */

test(
  "sharing requires matching original and current rights",

  () => {
    const rights = {
      kind: "standard",
      share: true,
      fee: 0,
      declaredAt: 1
    };

    const terms = {
      id: "j",
      version: 1,
      mode: "live",
      engine: "website",
      rights
    };

    const agreement = doc({
      owner: "a",

      terms,

      receipt: {
        ...terms,
        project: "p"
      },

      paymentStatus: "verified",
      fingerprint: "f"
    });

    const data = {
      ...rights,
      at: 1,
      owner: "a",
      version: 1,
      state: "cleared",
      fingerprint: "f"
    };

    const check = change =>
      consent(
        "j",
        scope,
        agreement,

        doc({
          ...data,
          ...change
        }),

        doc(data)
      );

    assert.equal(
      check({}),
      true
    );

    for (const change of [
      { share: false },
      { owner: "x" },
      { fee: 1 },
      { version: 2 }
    ]) {
      assert.equal(
        check(change),
        false
      );
    }
  }
);

/* ==========================================
   TEST 03 — TEMPLATE INTEGRITY
   ========================================== */

test(
  "template evidence rejects duplicates and changed content",

  () => {
    const files = library.map(t => ({
      path: t.path,
      digest: digest(t.source)
    }));

    const check = entries =>
      compareTemplates(
        entries,

        [
          {
            title: "Home",
            path: "/"
          }
        ],

        []
      );

    assert.equal(
      check(files).config,
      true
    );

    assert.equal(
      check([
        ...files,
        files[0]
      ]),
      null
    );

    files[0].digest = digest("edited");

    assert.equal(
      check(files).config,
      false
    );
  }
);

/* ==========================================
   TEST 04 — DEPENDENCY PROTECTION
   ========================================== */

test(
  "reject changed configuration dependencies",

  async () => {
    const t = library[1];

    await assert.rejects(
      reuse(
        {},

        {
          paths: [
            ...library.map(x => x.path),
            "src/app/page.tsx"
          ],

          file: {
            path: t.path,
            purpose: t.purpose,

            dependsOn: [
              "package.json"
            ]
          },

          dependencies: [
            {
              path: "package.json",
              source: "changed"
            }
          ]
        }
      ),

      /configuration mismatch/
    );
  }
);

/* ==========================================
   TEST 05 — MULTILINGUAL MEMORY SEARCH
   ========================================== */

test(
  "phrases and Unicode are ranked consistently",

  () => {
    const notes = [
      "café sales",
      "ＣＡＦÉ and sales"
    ].map(
      (text, seq) => ({
        seq,
        text
      })
    );

    assert.equal(
      rankNotes(
        notes,
        "café and sales"
      )[0].note.seq,

      1
    );

    assert.deepEqual(
      rankNotes(
        notes,
        "and the"
      ),

      []
    );
  }
);

/* ==========================================
   TEST 06 — CONTROL MEMORY SEARCH COSTS
   ========================================== */

test(
  "search rejects repeated cursors and bounds page reads",

  async () => {
    await assert.rejects(
      scanNotes(
        "shop",

        2,

        async () => ({
          rows: [],
          next: 2
        })
      ),

      /cursor/
    );

    const result = await scanNotes(
      "shop",

      10,

      async cursor => ({
        rows: [],
        next: cursor - 1
      })
    );

    assert.equal(
      result.cursor,
      5
    );
  }
);

/* ==========================================
   TEST 07 — INDUSTRY KNOWLEDGE ACCURACY
   ========================================== */

test(
  "no sector evidence means unknown coverage",

  async () => {
    const db = {
      collection: () => ({
        doc: id => id
      }),

      getAll:
        async (...ids) =>
          ids.map(() => doc({}))
    };

    const rows = await sectorReport(
      db,
      "test"
    );

    assert.ok(
      rows.length &&
      rows.every(
        r => r.coverage === null
      )
    );

    db.getAll = async () => [
      doc({
        packages: 1,
        repaired: 2
      })
    ];

    await assert.rejects(
      sectorReport(
        db,
        "test"
      ),

      /sector count/
    );
  }
);
