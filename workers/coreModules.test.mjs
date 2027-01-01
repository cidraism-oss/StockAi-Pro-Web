import "./testImports.mjs";

import test from "node:test";

import assert from "node:assert/strict";

const {
  websiteRegistry
} = await import(
  "../src/lib/moduleRegistry.ts"
);

const {
  resolveModules
} = await import(
  "../src/lib/moduleDependencies.ts"
);

const {
  websiteManifest,
  verifyWebsiteSelection
} = await import(
  "../src/lib/websiteManifest.ts"
);

const input = {
  owner: "u",
  project: "p",
  mode: "test",
  version: 1,
  fingerprint: "f",
  product: "Pages: Home, Contact",
  pages: 2,
  domain: "subdomain",
  selected: ["documents"]
};

test(
  "website definitions include transitive dependencies once",
  () => {
    const ids = resolveModules(
      websiteRegistry(),

      [
        "invoices",
        "reports"
      ]
    ).map(module => module.id);

    assert.deepEqual(
      ids,
      [
        "auth",
        "ledger",
        "invoices",
        "reports"
      ]
    );
  }
);

test(
  "reject invalid selections and dependency graphs",
  () => {
    const a = {
      id: "a",
      version: 1,
      requires: ["b"],
      conflicts: []
    };

    const b = {
      id: "b",
      version: 1,
      requires: [],
      conflicts: []
    };

    assert.throws(
      () => resolveModules(
        [a],
        ["a"]
      ),
      /Unknown/
    );

    assert.throws(
      () => resolveModules(
        [
          a,
          {
            ...b,
            requires: ["a"]
          }
        ],
        ["a"]
      ),
      /Circular/
    );

    assert.throws(
      () => resolveModules(
        [
          a,
          {
            ...b,
            conflicts: ["a"]
          }
        ],
        ["a"]
      ),
      /Conflicting/
    );

    assert.throws(
      () => resolveModules(
        [a, b],
        ["a", "a"]
      ),
      /Duplicate/
    );

    assert.throws(
      () => resolveModules(
        [a, b, b],
        ["b"]
      ),
      /duplicate/
    );
  }
);

test(
  "dependencies must appear in the approved module list",
  () => {
    const plan = websiteManifest(input);

    assert.deepEqual(
      plan.dependencies,
      [
        "auth",
        "files"
      ]
    );

    assert.deepEqual(
      plan.providers,
      ["files"]
    );

    assert.ok(
      plan.checks.includes(
        "Review documents"
      )
    );

    assert.equal(
      plan.deploymentAuthorised,
      false
    );

    const ids = plan.modules.map(
      module => module.id
    );

    assert.ok(
      ids.includes("voice") &&
      ids.includes("ai")
    );

    assert.deepEqual(
      verifyWebsiteSelection(
        input,
        plan.digest,
        ids
      ),
      plan
    );

    assert.throws(
      () => verifyWebsiteSelection(
        input,
        plan.digest,

        ids.filter(
          id => id !== "auth"
        )
      )
    );
  }
);

test(
  "scope changes invalidate the approved selection",
  () => {
    const plan = websiteManifest(input);

    for (const delta of [
      { owner: "other" },

      { project: "other" },

      { mode: "live" },

      { version: 2 },

      {
        product: "Pages: Home, About"
      },

      {
        domain: "existing"
      },

      {
        selected: ["shop"]
      }
    ]) {
      assert.throws(
        () => verifyWebsiteSelection(
          {
            ...input,
            ...delta
          },

          plan.digest,

          plan.modules.map(
            module => module.id
          )
        )
      );
    }

    assert.throws(
      () => websiteManifest({
        ...input,
        pages: 3
      })
    );

    assert.throws(
      () => websiteManifest({
        ...input,
        selected: ["unknown"]
      })
    );
  }
);
