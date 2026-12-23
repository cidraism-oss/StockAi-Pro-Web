import test from "node:test";

import assert from "node:assert/strict";

import {
  hash
} from "../src/lib/previewAccess.mjs";

import {
  checkOne
} from "./productionChecks.mjs";

/* ==========================================
   STOCKAI CORE
   PRODUCTION QUALITY CONTROL TESTS
   ========================================== */

function fixture(
  scenario
) {
  const owner = "owner";

  const project = "project";

  const job = "job";

  const mode = "live";

  const base =
    "source-v1-" + hash("base");

  const receipt =
    "package-v1-" + hash("release");

  const id = hash(
    JSON.stringify([
      mode,

      owner,

      project,

      job,

      receipt
    ])
  );

  /* ========================================
     CREATE SIMULATED WEBSITE SOURCE
     ======================================== */

  const files = [
    [
      "src/app/page.tsx",

      scenario === "demo"
        ? "demo: true"
        : "home"
    ],

    [
      "src/app/layout.tsx",

      "layout"
    ],

    [
      "tests/website.test.ts",

      "test"
    ],

    ["voice", "widget"],

    ["brain", "brain"],

    ["api", "api"]
  ];

  for (
    const f of files.slice(3)
  ) {
    f[0] =
      "src/" + f[0] + ".ts";
  }

  const data = Buffer.from(
    files.map(
      f => f[1]
    ).join("")
  );

  const entries = files.map(
    ([path, text]) => ({
      path,

      size:
        Buffer.byteLength(text),

      digest:
        hash(JSON.stringify(text))
    })
  );

  const digest = hash(
    JSON.stringify([
      base,

      files
    ])
  );

  /* ========================================
     SIMULATE APPROVED WEBSITE RELEASE
     ======================================== */

  const common = {
    owner,

    project,

    job,

    mode,

    base,

    receipt,

    digest,

    reviewId: id,

    approvedAt: 1,

    createdAt: 2
  };

  const task = {
    ...common,

    status:
      "awaiting_production_checks",

    attempts: 0
  };

  const agreement = {
    owner,

    "receipt.project":
      project,

    "terms.id":
      job,

    "terms.engine":
      "website",

    "terms.mode":
      mode,

    paymentStatus:
      "verified"
  };

  const t =
    "coreWebsitePublishQueue/" + id;

  const r =
    "coreWebsiteReleases/" + id;

  /* ========================================
     SIMULATE FIRESTORE DOCUMENTS
     ======================================== */

  const docs = {
    [t]: task,

    [r]: {
      ...common,

      format:
        "approved-source-v1",

      entries,

      count: 1,

      bytes:
        data.length
    },

    [r + "/chunks/0"]: {
      data
    },

    ["coreWebsiteReviews/" + id]: {
      ...common,

      state: "approved",

      createdAt: 1
    },

    ["coreBuildJobs/" + job]: {
      status: "completed",

      engine: "website",

      "workflow.receipts.packageDemo":
        receipt,

      scope: {
        owner,

        project,

        mode,

        quoteId: job,

        delivery: "demo"
      }
    },

    [
      "coreDemoDeployments/" +
      receipt
    ]: common,

    [
      "coreProductLinks/" +
      hash("website-demo-v1:" + job)
    ]: {
      ...common,

      paused: false,

      permission:
        "directory",

      source: base,

      pages: []
    },

    [
      "appBuilderPurchases/" +
      project
    ]: {
      ownerUid:
        owner,

      quoteId:
        job,

      mode
    },

    [
      "coreAgreements/" +
      job
    ]: agreement,

    "settings/coreEngines": {
      core: true,

      website: true
    },

    "settings/platform": {}
  };

  /* ========================================
     SIMULATE SOURCE VERSION CONTROL
     ======================================== */

  let version = 1;

  const doc = path => ({
    path,

    collection: k => ({
      doc: i =>
        doc(
          path + "/" + k + "/" + i
        )
    })
  });

  function snap(ref) {
    const d =
      docs[ref.path];

    const v =
      ref.path.endsWith("/chunks/0")
        ? version
        : 1;

    return {
      ref,

      id:
        ref.path.split("/").pop(),

      exists: !!d,

      data: () => d,

      get: k => d?.[k],

      updateTime: {
        v,

        isEqual:
          x => x.v === v
      }
    };
  }

  /* ========================================
     SIMULATE DATABASE TRANSACTIONS
     ======================================== */

  const q = {
    where: () => q,

    orderBy: () => q,

    limit: () => q
  };

  let first = true;

  const getAll =
    (...refs) => refs.map(snap);

  const tx = {
    getAll,

    get: x =>
      x === q

        ? (
            first
              ? (
                  first = false,

                  {
                    empty: true
                  }
                )

              : {
                  docs: [
                    snap(doc(t))
                  ]
                }
          )

        : snap(x),

    update:
      (ref, value) =>
        Object.assign(
          docs[ref.path],

          value
        ),

    create:
      (ref, value) =>
        docs[ref.path] = value
  };

  const db = {
    doc,

    collection: () => q,

    getAll,

    runTransaction:
      fn => fn(tx)
  };

  /* ========================================
     SIMULATE PRODUCTION TEST ENVIRONMENT
     ======================================== */

  const api = {
    widgetPath:
      "src/voice.ts",

    widget:
      "widget",

    brainPath:
      "src/brain.ts",

    apiPath:
      "src/api.ts",

    mounted:
      x => x === "layout",

    demoSource:
      path => path.slice(4, -3),

    inspectSources:
      () => [],

    isolatedCheck:
      () => async () => {
        /* SIMULATE PAYMENT WITHDRAWAL */

        if (
          scenario === "payment"
        ) {
          agreement.paymentStatus =
            "revoked";
        }

        /* SIMULATE SOURCE MODIFICATION */

        if (
          scenario === "change"
        ) {
          version++;
        }

        /* SIMULATE LOST WORKER OWNERSHIP */

        if (
          scenario === "lost"
        ) {
          task.token = "other";
        }

        /* SIMULATE RUNNER FAILURE */

        if (
          scenario === "retry" ||

          scenario === "limit"
        ) {
          throw Error();
        }

        return {
          passed: true,

          digest,

          errors: []
        };
      }
  };

  /* SIMULATE FINAL RETRY ATTEMPT */

  if (
    scenario === "limit"
  ) {
    task.attempts = 2;
  }

  return {
    db,

    api,

    task
  };
}

/* ==========================================
   EXECUTE AUTOMATED TEST SCENARIOS
   ========================================== */

for (
  const [
    scenario,

    expected
  ] of Object.entries({
    success:
      "production_checks_passed",

    demo:
      "held",

    payment:
      "held",

    change:
      "held",

    lost:
      "lost",

    retry:
      "awaiting_production_checks",

    limit:
      "held"
  })
) {
  test(
    scenario,

    async () => {
      const {
        db,

        api,

        task
      } = fixture(scenario);

      const result = await checkOne(
        db,

        hash("image"),

        new AbortController().signal,

        api
      );

      assert.equal(
        result.state,

        expected
      );

      assert.equal(
        Boolean(
          task.checkedDigest
        ),

        scenario === "success"
      );
    }
  );
}
