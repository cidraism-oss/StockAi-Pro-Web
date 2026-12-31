import "./testImports.mjs";

import test from "node:test";

import assert from "node:assert/strict";

import ts from "typescript";

const { architecture } = await import(
  "../src/lib/architecture.ts"
);

const { websiteSourcePlan } = await import(
  "../src/lib/sourcePlan.ts"
);

const { assembleWebsite } = await import(
  "../src/lib/websiteAssembly.ts"
);

const product =
  "Pages: Home, Contact\nLayout: StockAI Standard";

const brief = {
  version: 1,
  fingerprint: "f",
  status: "Customer confirmed",
  pending: [],

  answers: {
    engine: "website",
    product
  },

  choices: [],

  source: {
    options: [],
    followups: []
  }
};

const spec = {
  brief,

  quoted: [
    "website",
    "ai",
    "voice"
  ],

  pages: 2,
  domain: "existing",
  finance: [],

  advice: {
    summary: "Site",
    steps: ["Build"],
    questions: []
  }
};

const design = architecture(spec);

const moduleIds = design.modules.map(m => m.id);

const scope = {
  owner: "u",
  project: "p",
  mode: "test",
  delivery: "demo",
  approvedIds: moduleIds
};

const plan = pages =>
  websiteSourcePlan(scope, {
    moduleIds,
    pages,
    needsReview: design.needsReview
  });

function payload() {
  const { pages, files } = plan(
    design.screens
  );

  return {
    pages,

    paths: files.map(f => f.path),

    file: files.find(
      f => f.path === "src/app/layout.tsx"
    ),

    requirements: {
      product
    },

    assistant: design.assistant,

    dependencies: [
      {
        path: "src/components/Assistant.tsx",

        source:
          "export default function Assistant(){return null}"
      }
    ]
  };
}

const run = (
  data,
  signal = new AbortController().signal
) =>
  assembleWebsite(
    JSON.stringify(data),
    signal
  );

test(
  "scope and routes remain bound to the approved plan",
  () => {
    assert.throws(() =>
      architecture({
        ...spec,

        quoted: [
          "website",
          "ai"
        ]
      })
    );

    assert.throws(() =>
      plan([...design.screens].reverse())
    );

    assert.throws(() =>
      plan([
        design.screens[0],
        design.screens[0]
      ])
    );

    assert.throws(() =>
      plan([
        design.screens[0],

        {
          title: "API",
          path: "/api/x"
        }
      ])
    );
  }
);

test(
  "layout renders approved links and treats titles as text",
  async () => {
    const data = payload();

    data.pages[1].title =
      "</a><script>alert(1)</script>";

    const result = await run(data);

    assert.equal(
      result.kind,
      "candidate"
    );

    const { source } = result.value.value;

    assert.match(
      source,
      /href="\/page-2"/
    );

    assert.doesNotMatch(
      source,
      /<script>|data-stockai-catalogue/
    );

    assert.equal(
      ts.createSourceFile(
        "layout.tsx",
        source,
        ts.ScriptTarget.Latest,
        true
      ).parseDiagnostics.length,
      0
    );
  }
);

test(
  "catalogue binding requires both files",
  async () => {
    const data = payload();

    data.paths.push(
      "src/server/features/shop.ts"
    );

    assert.equal(
      (await run(data)).kind,
      "stop"
    );

    data.paths.push(
      "src/app/api/features/shop/route.ts"
    );

    assert.match(
      (await run(data)).value.value.source,
      /data-stockai-catalogue="active"/
    );
  }
);

test(
  "cancellation stops and custom layout falls through",
  async () => {
    const data = payload();

    assert.equal(
      (
        await run(
          data,
          AbortSignal.abort()
        )
      ).kind,
      "stop"
    );

    data.requirements.product =
      "Custom layout";

    assert.equal(
      (await run(data)).kind,
      "miss"
    );
  }
);
