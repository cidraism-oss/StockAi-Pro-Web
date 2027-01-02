import test from "node:test";

import assert from "node:assert/strict";

import {
  digest
} from "./paidCandidate.mjs";

import {
  paidPreviewService
} from "./paidPreviewService.mjs";

function fixture() {
  const key =
    digest("key");

  const image =
    digest("image");

  const review =
    digest("review");

  const base =
    "source-v1-" +
    digest("base");

  const path =
    "src/app/page.tsx";

  const text =
    "sample";

  const data =
    Buffer.from(text);

  const checksum =
    digest([
      base,

      [
        [
          path,

          text
        ]
      ]
    ]);

  const reference =
    "stockai-revision-" +
    key;

  const common = {
    key,

    owner:
      "u",

    project:
      "p",

    review,

    job:
      "j",

    image,

    base,

    executionAuthorised:
      false,

    deploymentAuthorised:
      false,

    checkedAt:
      1,

    productionDigest:
      digest("live"),

    planDigest:
      digest("plan"),

    draftDigest:
      digest("draft")
  };

  const staged = {
    ...common,

    state:
      "preview_staged",

    previewDigest:
      checksum
  };

  const rows = {
    paidRevisionPreviewPackages: {
      ...common,

      state:
        "pending_preview",

      createdAt:
        2,

      originalDigest:
        checksum,

      digest:
        checksum,

      bytes:
        data.length,

      count:
        1,

      entries: [
        {
          path,

          size:
            data.length,

          digest:
            digest(text)
        }
      ]
    },

    revisionPlanningQueue:
      staged,

    paidRevisionCandidates: {
      ...staged,

      digest:
        checksum,

      checkedDigest:
        checksum
    },

    paidRevisionDecisions: {
      key,

      previewDigest:
        checksum,

      at:
        2,

      action:
        "clean"
    },

    paidRevisionPlans: {
      ...common,

      requestId:
        digest([
          "u",

          "p",

          review
        ]),

      source:
        "s",

      receipt:
        "r"
    },

    "settings/coreEngines": {
      core: true,

      website: true
    },

    "settings/platform": {
      maintenance: false
    },

    liveRevisionRequests: {
      ...common,

      reference,

      state:
        "paid",

      paymentStatus:
        "verified"
    },

    payments: {
      reference,

      customerId:
        "u",

      project:
        "p",

      agreementId:
        "j",

      mode:
        "live",

      status:
        "success",

      provider:
        "paystack",

      productType:
        "website-revision",

      currency:
        "ZAR"
    },

    coreWebsiteProductionSources: {
      digest:
        common.productionDigest,

      base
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
    },

    chunk: {
      data
    }
  };

  const snap = r => ({
    data:
      () => r,

    exists:
      !!r,

    get:
      k => r?.[k]
  });

  const tx = {
    get:
      r => snap(rows[r.id]),

    getAll:
      (...refs) =>
        refs.map(txGet)
  };

  function txGet(r) {
    return tx.get(r);
  }

  const db = {
    doc: name => ({
      id:
        name.startsWith("settings/")

          ? name

          : name.split("/")[0],

      collection: () => ({
        doc: () => ({
          id: "chunk"
        })
      })
    }),

    runTransaction:
      fn => fn(tx)
  };

  const auth = {
    uid: "u",

    key,

    expiresAt:
      Date.now() + 60000
  };

  const stats = {
    starts: 0,

    stops: 0
  };

  const stop =
    new AbortController();

  const service =
    paidPreviewService({
      db,

      image,

      signal:
        stop.signal,

      authenticate:
        () => auth,

      api: {
        productionAccess:
          () => ({
            root: {
              id: "live"
            }
          }),

        verifiedRelease:
          (_, __, row) => row
      },

      launch:
        async (_, snapshot) => {
          assert.equal(
            snapshot.files.get(path),

            text
          );

          stats.starts++;

          return {
            close() {
              stats.stops++;
            },

            page() {
              stats.onRead?.();

              return {
                status:
                  200,

                body:
                  Buffer.from("preview"),

                type:
                  "text/html"
              };
            }
          };
        }
    });

  const read = (
    path = "/",

    method = "GET"
  ) =>
    service.serve(
      new Request(
        "https://preview.example" +
        path,

        {
          method
        }
      )
    );

  return {
    rows,

    auth,

    stats,

    read,

    stop
  };
}

test(
  "reuse one verified host and stop on shutdown",

  async () => {
    const {
      read,

      stats,

      stop
    } = fixture();

    const [
      a,

      b
    ] = await Promise.all([
      read(),

      read("/page-2")
    ]);

    assert.equal(
      await a.text(),

      "preview"
    );

    assert.equal(
      b.status,

      200
    );

    assert.match(
      a.headers.get("cache-control"),

      /no-store/
    );

    assert.match(
      a.headers.get(
        "content-security-policy"
      ),

      /sandbox/
    );

    assert.equal(
      stats.starts,

      1
    );

    stop.abort();

    assert.equal(
      stats.stops,

      1
    );

    assert.equal(
      (await read()).status,

      404
    );
  }
);

test(
  "reject wrong owner, expiry, stale release, refund and damaged chunks",

  async () => {
    for (
      const change of [
        f =>
          f.auth.uid = "other",

        f =>
          f.auth.expiresAt = 0,

        f =>
          f.rows.live.job = "other",

        f =>
          f.rows.payments.status =
            "refunded",

        f =>
          f.rows.chunk.data.fill(0),

        f =>
          f.rows.paidRevisionDecisions
            .previewDigest = "other"
      ]
    ) {
      const f =
        fixture();

      change(f);

      assert.equal(
        (await f.read()).status,

        404
      );

      assert.equal(
        f.stats.starts,

        0
      );

      f.stop.abort();
    }
  }
);

test(
  "block writes, API paths, scripts and query strings",

  async () => {
    const {
      read,

      stats,

      stop
    } = fixture();

    assert.equal(
      (
        await read(
          "/",

          "POST"
        )
      ).status,

      405
    );

    for (
      const path of [
        "/api/orders",

        "/_next/static/app.js",

        "/?key=example"
      ]
    ) {
      assert.equal(
        (
          await read(path)
        ).status,

        404
      );
    }

    assert.equal(
      stats.starts,

      0
    );

    stop.abort();
  }
);

test(
  "withhold content when access changes during rendering",

  async () => {
    const {
      read,

      rows,

      stats,

      stop
    } = fixture();

    stats.onRead =
      () => {
        rows.revisionPlanningQueue.state =
          "cancelled";
      };

    assert.equal(
      (await read()).status,

      404
    );

    assert.equal(
      stats.stops,

      1
    );

    stop.abort();
  }
);
