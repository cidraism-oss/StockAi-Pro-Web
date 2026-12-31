import test from "node:test";
import assert from "node:assert/strict";

import {
  registerHooks
} from "node:module";

import "./testImports.mjs";

import {
  hash
} from "../src/lib/previewAccess.mjs";

const hook = registerHooks({
  resolve(name, context, next) {
    if (name === "server-only") {
      return {
        shortCircuit: true,
        url: "data:text/javascript,export {}"
      };
    }

    return next(name, context);
  }
});

const { productionPlan } = await import(
  "../src/lib/productionPlan.ts"
);

const { convertWebsiteSource } = await import(
  "../src/lib/convertWebsiteSource.ts"
);

const {
  brainPath,
  apiPath,
  demoSource
} = await import(
  "../src/lib/demoAssistant.ts"
);

const {
  widget,
  widgetPath
} = await import(
  "../src/lib/voiceWidget.ts"
);

hook.deregister();

const screens = [
  {
    title: "Home",
    path: "/"
  }
];

const design = {
  screens,
  engine: "website",
  domain: "subdomain",
  needsReview: false,

  modules: [
    "ai",
    "voice"
  ].map(id => ({
    id,
    kind: "CORE module"
  })),

  integrations: [],

  assistant: {
    enabled: true,
    voice: true,
    microphone: "opt-in",
    textFallback: true
  }
};

const env = {
  FIREBASE_ADMIN_PROJECT_ID: "test",
  FIREBASE_ADMIN_CLIENT_EMAIL: "test",
  FIREBASE_ADMIN_PRIVATE_KEY: "test"
};

function fixture(extra = []) {
  const files = new Map([
    [
      brainPath,
      demoSource(brainPath, screens)
    ],

    [
      apiPath,
      demoSource(apiPath, screens)
    ],

    [
      widgetPath,
      widget
    ],

    [
      "src/app/layout.tsx",

      'import Assistant from "@/components/Assistant"; export default function Layout(){return <html><body><Assistant /></body></html>}'
    ],

    [
      "src/app/page.tsx",

      "export default function Home(){return <main>Home</main>}"
    ],

    [
      "tests/website.test.ts",

      "export {};"
    ],

    ...extra
  ]);

  const data = Buffer.from(
    [...files.values()].join("")
  );

  const base =
    "source-v1-" + hash("base");

  const source = {
    owner: "owner",
    project: "project",
    job: "job",

    receipt:
      "package-v1-" + hash("pack"),

    mode: "live",
    format: "approved-source-v1",
    base,

    digest: hash(
      JSON.stringify([
        base,
        [...files]
      ])
    ),

    count: 1,
    bytes: data.length,

    entries: [...files].map(
      ([path, text]) => ({
        path,

        size: Buffer.byteLength(text),

        digest: hash(
          JSON.stringify(text)
        )
      })
    )
  };

  return [
    source,
    [data]
  ];
}

test(
  "built-in assistant can be converted without provider credentials",
  () => {
    const [s, c] = fixture();

    const plan = productionPlan(
      s,
      c,
      design,
      env
    );

    assert.deepEqual(
      plan.missingSettings,
      []
    );

    assert.deepEqual(
      plan.changes,
      []
    );

    assert.equal(
      plan.deploymentAuthorised,
      false
    );

    assert.doesNotThrow(() =>
      convertWebsiteSource(
        s,
        c,
        screens,
        s.receipt
      )
    );
  }
);

test(
  "modified assistant does not qualify for the directory exception",
  () => {
    const [s, c] = fixture([
      [
        brainPath,
        "export {};"
      ]
    ]);

    const plan = productionPlan(
      s,
      c,
      design,
      env
    );

    assert.ok(
      plan.missingSettings.includes(
        "OPENAI_API_KEY"
      )
    );

    assert.throws(() =>
      convertWebsiteSource(
        s,
        c,
        screens,
        s.receipt
      )
    );
  }
);

test(
  "unknown feature paths and damaged chunks are rejected",
  () => {
    for (const path of [
      "src/server/features/extra.ts",

      "src/app/api/features/shop/private/route.ts"
    ]) {
      assert.throws(
        () =>
          productionPlan(
            ...fixture([
              [
                path,
                "export {};"
              ]
            ]),
            design,
            env
          ),

        /feature/
      );
    }

    const [s, c] = fixture();

    c[0][0] ^= 1;

    assert.throws(() =>
      productionPlan(
        s,
        c,
        design,
        env
      )
    );
  }
);
