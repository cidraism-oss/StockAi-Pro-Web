import test from "node:test";

import assert from "node:assert/strict";

import {
  readFileSync
} from "node:fs";

import {
  createRequire
} from "node:module";

import ts from "typescript";

const require = createRequire(
  import.meta.url
);

const mocks = {
  "server-only": {},
  websiteProviderScope: {},
  websiteStorefront: {},
  demoAssistant: {},
  codeKnowledge: {}
};

function load(name) {
  const js = ts.transpileModule(
    readFileSync(
      "src/lib/" + name + ".ts",
      "utf8"
    ),
    {
      compilerOptions: {
        target: ts.ScriptTarget.ES2022,

        module: ts.ModuleKind.CommonJS,

        esModuleInterop: true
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
      mocks[
        k.replace(/^\.\//, "")
      ] ?? require(k)
  );

  return mocks[name] = out;
}

const {
  digest: hash
} = load("knowledgePrivacy");

const {
  library
} = load("componentLibrary");

const {
  widget,
  widgetPath
} = load("voiceWidget");

const samples = new Map([
  ...library.map(
    t => [t.path, t.source]
  ),

  [
    widgetPath,
    widget
  ],

  [
    "src/lib/translations.ts",
    "export const site={};"
  ],

  [
    "src/app/layout.tsx",
    'import "@/components/Assistant";'
  ],

  [
    "src/app/page.tsx",
    'import "@/lib/translations";'
  ],

  [
    "src/app/api/assistant/route.ts",
    "export const POST=()=>null;"
  ],

  [
    "tests/website.test.ts",
    'import "node:test";'
  ]
]);

mocks.featurePlan = {
  financeIds: []
};

load("databaseSchema");

load("databasePlan");

const {
  websiteSourcePlan
} = load("sourcePlan");

const scope = {
  owner: "user",
  project: "site",
  mode: "test",
  delivery: "demo",
  quoteId: "job"
};

const moduleIds = [
  "ai",
  "voice"
];

const pages = [
  {
    title: "Home",
    path: "/"
  }
];

const plan = websiteSourcePlan(
  {
    ...scope,
    approvedIds: moduleIds
  },
  {
    moduleIds,
    pages,
    needsReview: false
  }
);

samples.set(
  "src/server/data.ts",
  'import "./access";'
);

samples.set(
  "src/app/globals.css",
  "body{margin:0}"
);

const base = new Map(
  plan.files.map(
    ({ path }) => [
      path,
      samples.get(path) ??
        "export {};"
    ]
  )
);

load("sourceRecords");

load("sourceRules");

const {
  inspectSources,
  inspectWebsite
} = load("sourceInspection");

const {
  readBody,
  readJson
} = load("uploadShield");

test(
  "Approved templates and voice widget pass static review",
  () => {
    assert.deepEqual(
      inspectSources(base),
      []
    );
  }
);

test(
  "Configuration drift, client server dependencies and path collisions stop repair",
  () => {
    for (
      const [path, text] of [
        [
          "package.json",
          "{}"
        ],

        [
          "src/app/Page.tsx",
          "export {}"
        ],

        [
          "src/app/home.tsx",
          "<iframe />"
        ],

        [
          "src/app/theme.css",
          "a{background:url(x)}"
        ],

        [
          "src/lib/translations.ts",
          'import "@/server/data";'
        ]
      ]
    ) {
      const files = new Map(base);

      files.set(
        "src/server/access.ts",
        "export {}"
      );

      files.set(
        "src/server/data.ts",
        'import "./access";'
      );

      files.set(
        path,
        text
      );

      assert.match(
        inspectSources(files)[0],
        /Shield network, environment/
      );
    }
  }
);

function fixture() {
  const key = "a".repeat(64);

  const digest = "b".repeat(64);

  const hashes = [];

  const rows = new Map();

  const root =
    "coreBuildJobs/job";

  const art =
    root + "/artifacts/";

  const manifest =
    art + "source-v1";

  for (const [path, source] of base) {
    rows.set(
      manifest +
        "/files/" +
        hash(path),

      {
        path,

        source,

        status: "complete",

        digest: hash(source),

        fingerprint: hash([
          key,
          hashes.length,
          hashes
        ])
      }
    );

    hashes.push(
      hash(source)
    );
  }

  const receipt =
    "source-v1-" +
    hash([key, hashes]);

  rows.set(
    root,
    {
      engine: "website",

      scope,

      "workflow.receipts.design":
        "architecture-v1-" + digest,

      "workflow.receipts.generate":
        receipt
    }
  );

  rows.set(
    root + "/tasks/generate",
    {
      status: "completed",

      operation: "job:generate",

      receipt
    }
  );

  rows.set(
    art + "architecture-v1",
    {
      ...scope,

      operation: "job:design",

      digest,

      design: {
        engine: "website",

        modules: moduleIds.map(
          id => ({ id })
        ),

        screens: pages,

        needsReview: false
      }
    }
  );

  rows.set(
    manifest,
    {
      key,

      digest,

      plan: structuredClone(plan),

      total: base.size,

      completed: base.size
    }
  );

  const collection = k => ({
    doc: id => ({
      path: k + "/" + id,

      collection: n =>
        collection(
          k + "/" + id + "/" + n
        )
    })
  });

  const tx = {
    getAll: async (...refs) =>
      refs.map(r => ({
        get: k =>
          rows.get(r.path)?.[k]
      })),

    set: (r, v) =>
      rows.set(r.path, v)
  };

  return {
    rows,

    manifest,

    report:
      art + "inspection-v1",

    db: {
      collection,

      runTransaction: fn =>
        fn(tx)
    }
  };
}

test(
  "Inspection records only a verified snapshot for isolated checks",
  async () => {
    const {
      rows,
      db,
      report
    } = fixture();

    const result =
      await inspectWebsite(
        db,
        "job"
      );

    assert.deepEqual(
      result.files,
      base
    );

    assert.equal(
      rows.get(report).status,
      "ready-for-isolated-checks"
    );

    assert.equal(
      rows.get(report).files,
      undefined
    );
  }
);

test(
  "Manifest changes and altered records prevent an inspection report",
  async () => {
    for (
      const change of [
        "plan",
        "source",
        "fingerprint"
      ]
    ) {
      const {
        rows,
        manifest,
        report,
        db
      } = fixture();

      if (change === "plan") {
        rows.get(
          manifest
        ).plan.files[0].purpose =
          "Changed";
      } else {
        rows.get(
          manifest +
            "/files/" +
            hash(widgetPath)
        )[change] = "Changed";
      }

      await assert.rejects(
        inspectWebsite(
          db,
          "job"
        ),
        /Manifest mismatch|Invalid source/
      );

      assert.ok(
        !rows.has(report)
      );
    }
  }
);

test(
  "Upload reader validates declared sizes and JSON object format",
  async () => {
    const type =
      "application/json";

    const req = (
      body,
      size
    ) =>
      new Request(
        "https://example.org",
        {
          method: "POST",

          body,

          headers: {
            "Content-Type": type,

            "Content-Length":
              String(size)
          }
        }
      );

    assert.deepEqual(
      await readJson(
        req("{}", 2),
        8
      ),
      {}
    );

    await assert.rejects(
      readBody(
        req("{}", 1),
        type,
        8
      ),
      {
        status: 413
      }
    );

    await assert.rejects(
      readBody(
        req("{}", 3),
        type,
        8
      ),
      {
        status: 400
      }
    );

    await assert.rejects(
      readJson(
        req("[]", 2),
        8
      ),
      {
        status: 400
      }
    );
  }
);
