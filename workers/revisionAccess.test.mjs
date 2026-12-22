import test from "node:test";

import assert from "node:assert/strict";

import {
  access,
  hash,
  matchesPreview
} from "../src/lib/previewAccess.mjs";

import {
  deliveryReceipt
} from "./revisionDelivery.mjs";

/* ==========================================
   STOCKAI CORE WEBSITE REVISION TESTS
   ========================================== */

function fixture() {
  const owner = "owner";

  const project = "project";

  const job = "job";

  const mode = "test";

  const identity = {
    owner,
    project,
    job,
    mode
  };

  const original =
    "package-v1-" + hash("base");

  const build = {
    status: "completed",

    engine: "website",

    "workflow.receipts.packageDemo":
      original,

    scope: {
      ...identity,

      delivery: "demo",

      quoteId: job
    }
  };

  const slot = {
    ...identity,

    receipt: original,

    status: "hosting",

    lease: "lease",

    expires: Date.now() + 60000,

    leaseUntil: Date.now() + 30000
  };

  /* ========================================
     SIMULATED FIRESTORE DOCUMENTS
     ======================================== */

  const docs = {
    ["coreBuildJobs/" + job]: build,

    ["coreDemoDeployments/" + original]:
      slot,

    [
      "coreProductLinks/" +
      hash("website-demo-v1:" + job)
    ]: {
      ...identity,

      paused: false
    },

    ["appBuilderPurchases/" + project]: {
      ownerUid: owner,

      quoteId: job,

      mode
    },

    ["coreAgreements/" + job]: {
      owner,

      "receipt.project": project,

      "terms.id": job,

      "terms.mode": mode,

      "terms.engine": "website",

      paymentStatus: "test_only"
    },

    "settings/coreEngines": {
      core: true,

      website: true
    },

    "settings/platform": {}
  };

  const snapshot = path => ({
    exists: !!docs[path],

    get: field =>
      docs[path]?.[field],

    data: () =>
      docs[path]
  });

  const tx = {
    get: snapshot,

    getAll: (...paths) =>
      paths.map(snapshot)
  };

  /* ========================================
     SIMULATE WEBSITE REVISION DELIVERY
     ======================================== */

  function revise(candidateId) {
    const sourceReceipt =
      build.previewReceipt ?? original;

    const revisionId = hash(
      JSON.stringify([
        mode,

        owner,

        project,

        job,

        sourceReceipt
      ])
    );

    const digest = hash(
      candidateId
    );

    const receipt = deliveryReceipt(
      revisionId,

      candidateId,

      digest
    );

    const delivery = {
      ...identity,

      sourceReceipt,

      candidateId,

      digest,

      receipt
    };

    const row = {
      ...slot,

      ...delivery,

      revisionId
    };

    docs[
      "coreWebsiteDeliveries/" +
      revisionId
    ] = delivery;

    docs[
      "coreDemoDeployments/" +
      receipt
    ] = row;

    build.previewReceipt = receipt;

    return {
      delivery,

      row,

      receipt
    };
  }

  return {
    build,

    docs,

    original,

    revise,

    slot,

    read: () => access(
      {
        doc: path => path
      },

      tx,

      job,

      owner
    )
  };
}

/* ==========================================
   TEST MULTIPLE WEBSITE REVISIONS
   ========================================== */

test(
  "Original and subsequent revisions use the correct active package",

  async () => {
    const f = fixture();

    assert.equal(
      (await f.read()).receipt,

      f.original
    );

    for (
      const candidate of [
        "planned",
        "repaired"
      ]
    ) {
      const {
        receipt
      } = f.revise(candidate);

      const preview =
        await f.read();

      assert.equal(
        preview.receipt,

        receipt
      );

      assert.equal(
        preview.ready,

        true
      );
    }
  }
);

/* ==========================================
   TEST PREVIOUS SESSION INVALIDATION
   ========================================== */

test(
  "Old session fails even when lease and expiry are reused",

  async () => {
    const f = fixture();

    const local = {
      ...f.slot,

      host: {
        closed: false
      }
    };

    const session = {
      ...f.slot
    };

    const matches = async () =>
      matchesPreview(
        await f.read(),

        session,

        local,

        "test"
      );

    assert.equal(
      await matches(),

      true
    );

    session.receipt = f.original;

    const {
      receipt
    } = f.revise("next");

    assert.equal(
      await matches(),

      false
    );

    session.receipt = receipt;

    assert.equal(
      await matches(),

      true
    );

    local.host.closed = true;

    assert.equal(
      await matches(),

      false
    );
  }
);

/* ==========================================
   TEST INVALID REVISION CONDITIONS
   ========================================== */

for (
  const [name, change] of Object.entries({
    "Missing delivery ledger":
      (f, r) =>
        delete f.docs[
          "coreWebsiteDeliveries/" +
          r.row.revisionId
        ],

    "Incorrect owner":
      (_, r) =>
        r.delivery.owner = "other",

    "Incorrect operating mode":
      (_, r) =>
        r.row.mode = "live",

    "Incorrect website source":
      (f, r) =>
        r.delivery.sourceReceipt =
          "package-v1-" + hash("other"),

    "Altered candidate":
      (_, r) =>
        r.row.candidateId =
          r.delivery.candidateId =
            "other",

    "Altered source digest":
      (_, r) =>
        r.row.digest = hash("other"),

    "Invalid website pointer":
      f =>
        f.build.previewReceipt = "bad",

    "Missing website deployment":
      (f, r) =>
        delete f.docs[
          "coreDemoDeployments/" +
          r.receipt
        ],

    "Platform previews paused":
      f =>
        f.docs[
          "settings/platform"
        ].demosPaused = true
  })
) {
  test(
    name + " denies access without fallback",

    async () => {
      const f = fixture();

      change(
        f,

        f.revise("next")
      );

      assert.equal(
        await f.read(),

        null
      );
    }
  );
}

/* ==========================================
   TEST EXPIRED HOSTING LEASE
   ========================================== */

test(
  "Expired revised website host becomes unavailable",

  async () => {
    const f = fixture();

    f.revise(
      "next"
    ).row.leaseUntil =
      Date.now() - 1;

    assert.equal(
      (await f.read()).ready,

      false
    );
  }
);
