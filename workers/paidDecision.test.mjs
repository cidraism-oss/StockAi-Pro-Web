import "./testImports.mjs";

import test from "node:test";

import assert from "node:assert/strict";

import {
  createHash
} from "node:crypto";

const {
  previewDecision
} = await import(
  "../src/lib/paidPreviewDecision.ts"
);

const {
  revisionNotice
} = await import(
  "../src/lib/revisionNotice.ts"
);

const key =
  "a".repeat(64);

const review =
  "b".repeat(64);

const expected =
  "c".repeat(64);

const request =
  createHash("sha256")
    .update(
      JSON.stringify([
        "u",

        "p",

        review
      ])
    )
    .digest("hex");

const reference =
  "stockai-revision-" + key;

function fixture() {
  const base = {
    owner:
      "u",

    project:
      "p",

    key,

    review,

    job:
      "j",

    productionDigest:
      "live",

    planDigest:
      "plan",

    draftDigest:
      "draft",

    previewDigest:
      expected,

    executionAuthorised:
      false,

    deploymentAuthorised:
      false
  };

  const rows = {
    ["paidRevisionPreviewPackages/" + key]: {
      ...base,

      state:
        "pending_preview",

      digest:
        expected
    },

    ["revisionPlanningQueue/" + key]: {
      ...base,

      state:
        "preview_staged"
    },

    ["paidRevisionCandidates/" + key]: {
      ...base,

      state:
        "preview_staged"
    },

    ["paidRevisionDecisions/" + key]: {
      key,

      previewDigest:
        expected
    },

    ["paidRevisionPlans/" + key]: {
      ...base,

      requestId:
        request,

      source:
        "s",

      receipt:
        "r"
    },

    ["liveRevisionRequests/" + request]: {
      ...base,

      reference,

      state:
        "paid",

      paymentStatus:
        "verified"
    },

    ["payments/" + reference]: {
      reference,

      customerId:
        "u",

      project:
        "p",

      agreementId:
        "j",

      status:
        "success",

      mode:
        "live",

      provider:
        "paystack",

      productType:
        "website-revision",

      currency:
        "ZAR"
    },

    ["coreWebsiteProductionSources/" + review]: {
      digest:
        "live"
    },

    "settings/coreEngines": {
      core:
        true,

      website:
        true,

      paidRevisionPreview:
        true
    },

    live: {
      reviewId:
        review,

      job:
        "j",

      sourceDigest:
        "s",

      receipt:
        "r"
    }
  };

  const doc = id => ({
    id,

    update:
      data =>
        Object.assign(
          rows[id],

          data
        )
  });

  const get = ref => ({
    data:
      () => rows[ref.id],

    get:
      k => rows[ref.id]?.[k]
  });

  const tx = {
    get,

    getAll:
      (...refs) =>
        refs.map(get),

    update:
      (ref, data) =>
        ref.update(data),

    set:
      (ref, data) => {
        rows[ref.id] = {
          ...rows[ref.id],

          ...data
        };
      },

    create(ref, data) {
      assert.ok(
        !rows[ref.id]
      );

      rows[ref.id] =
        data;
    }
  };

  const db = {
    doc,

    runTransaction:
      fn => fn(tx)
  };

  const api = {
    productionAccess:
      () => ({
        root:
          doc("live")
      }),

    verifiedRelease:
      () => get(
        doc("live")
      )
  };

  return {
    rows,

    decide: (
      action,

      extra = {},

      uid = "u"
    ) =>
      previewDecision(
        db,

        api,

        uid,

        {
          key,

          action,

          expected,

          ...extra
        }
      ),

    notify:
      send =>
        revisionNotice(
          db,

          api,

          key,

          send
        )
  };
}

test(
  "approval queues validation once and cannot be reversed",

  async () => {
    const f =
      fixture();

    const first =
      await f.decide("approve");

    assert.deepEqual(
      await f.decide("approve"),

      first
    );

    assert.equal(
      f.rows[
        "paidRevisionReleaseQueue/" + key
      ].deploymentAuthorised,

      false
    );

    await assert.rejects(
      f.decide("reject")
    );
  }
);

test(
  "block wrong owner, stale preview and revoked payment",

  async () => {
    const f =
      fixture();

    await assert.rejects(
      f.decide(
        "approve",

        {},

        "other"
      )
    );

    await assert.rejects(
      f.decide(
        "approve",

        {
          expected: key
        }
      )
    );

    f.rows[
      "payments/" + reference
    ].status = "refunded";

    await assert.rejects(
      f.decide("approve")
    );
  }
);

test(
  "changes require feedback and neither changes nor rejection publishes",

  async () => {
    for (
      const action of [
        "changes",

        "reject"
      ]
    ) {
      const f =
        fixture();

      await assert.rejects(
        f.decide("changes")
      );

      await f.decide(
        action,

        action === "changes"

          ? {
              note: "Update hours"
            }

          : {}
      );

      assert.equal(
        f.rows[
          "paidRevisionReleaseQueue/" + key
        ],

        undefined
      );

      assert.equal(
        await f.notify(
          () => assert.fail()
        ),

        false
      );
    }
  }
);

test(
  "issue a short-lived ticket and store only its hash",

  async () => {
    const f =
      fixture();

    const {
      ticket,

      expiresAt
    } = await f.decide("open");

    assert.match(
      ticket,

      /^[a-f0-9]{64}$/
    );

    assert.ok(
      expiresAt > Date.now() &&

      !JSON.stringify(
        f.rows
      ).includes(ticket)
    );
  }
);

test(
  "one initial message and one reminder",

  async () => {
    const f =
      fixture();

    const send =
      async (_, id) => id;

    assert.equal(
      await f.notify(send),

      true
    );

    assert.equal(
      await f.notify(send),

      false
    );

    f.rows[
      "paidRevisionNotices/" + key
    ].sentAt -=
      49 * 3600000;

    assert.equal(
      await f.notify(send),

      true
    );

    assert.equal(
      await f.notify(send),

      false
    );
  }
);

test(
  "uncertain email delivery stops automatic resends",

  async () => {
    const f =
      fixture();

    await assert.rejects(
      f.notify(
        async () => {
          throw Error("timeout");
        }
      )
    );

    assert.equal(
      await f.notify(
        () => assert.fail()
      ),

      false
    );
  }
);
