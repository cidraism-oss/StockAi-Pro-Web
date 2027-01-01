import test from "node:test";

import assert from "node:assert/strict";

import {
  readFileSync
} from "node:fs";

import {
  createRequire
} from "node:module";

import {
  EventEmitter
} from "node:events";

import sharp from "sharp";

import ts from "typescript";

/* ==========================================
   STOCKAI-PRO PRODUCT SECURITY TESTS
   ========================================== */

const req = createRequire(
  import.meta.url
);

const release =
  "c".repeat(64);

/* ==========================================
   SIMULATED APPLICATION ENVIRONMENT
   ========================================== */

function setup() {
  const rows = new Map([
    [
      "catalogue/item",

      {
        version:
          1
      }
    ]
  ]);

  const site = {
    owner:
      "buyer",

    project:
      "shop",

    publicCatalogue: {
      productIds: [
        "item"
      ],

      enabled:
        true,

      version:
        1
    }
  };

  rows.set(
    "coreWebsiteConversionPlans/" +
      release,

    site
  );

  rows.set(
    "orders/historical",

    {
      amount:
        5
    }
  );

  const env = {};

  const frames = [];

  const calls = [];

  /* ========================================
     SIMULATED FIRESTORE DATABASE
     ======================================== */

  const snap = k => ({
    exists:
      rows.has(k),

    get:
      x => rows.get(k)?.[x],

    data:
      () => rows.get(k)
  });

  const getAll =
    (...keys) =>
      keys.map(snap);

  const collection =
    k => ({
      doc:
        (id = "event") =>
          k + "/" + id
    });

  const tx = {
    get:
      snap,

    getAll,

    create:
      (k, v) =>
        rows.set(k, v),

    set:
      (k, v) =>
        rows.set(k, v),

    update:
      (k, v) =>
        Object.assign(
          rows.get(k),

          v
        ),

    delete:
      k => rows.delete(k)
  };

  const db = {
    getAll,

    collection,

    doc:
      k => k,

    runTransaction:
      fn => fn(tx)
  };

  let answer = "clean";

  const root = {
    collection
  };

  rows.set(
    root,

    {
      activeReviewId:
        release
    }
  );

  /* ========================================
     SIMULATED AUTHENTICATION AND SCANNERS
     ======================================== */

  const mocks = {
    store: {
      database:
        () => db
    },

    "server-only": {},

    identity: {
      identity:
        async () => ({
          db,

          uid:
            "buyer",

          role:
            "customer"
        })
    },

    productionAccess: {
      AccessDenied:
        class extends Error {},

      productionAccess:
        async () => ({
          root
        })
    },

    projectFinance: {
      safeId:
        Boolean
    },

    "node:net": {
      createConnection() {
        const s =
          new EventEmitter();

        s.destroy =
          () => {};

        s.write =
          b =>
            frames.push(
              Buffer.from(b)
            );

        queueMicrotask(
          () => {
            s.emit("connect");

            s.emit(
              "data",

              Buffer.from(
                "stream: OK\0"
              )
            );
          }
        );

        return s;
      }
    }
  };

  /* ========================================
     SIMULATED REMOTE SCANNER
     ======================================== */

  const send = async (
    url,

    opt
  ) => {
    calls.push(url);

    return Response.json({
      sha256:
        answer === "wrong"

          ? "bad"

          : opt.headers[
              "X-File-SHA256"
            ],

      verdict:
        answer === "wrong"

          ? "clean"

          : answer
    });
  };

  /* ========================================
     LOAD ACTUAL TYPESCRIPT IMPLEMENTATIONS
     ======================================== */

  function load(file) {
    const js = ts.transpileModule(
      readFileSync(
        "src/" + file + ".ts",

        "utf8"
      ),

      {
        compilerOptions: {
          esModuleInterop:
            true,

          target:
            ts.ScriptTarget.ES2022,

          module:
            ts.ModuleKind.CommonJS
        }
      }
    ).outputText;

    const out = {};

    new Function(
      "exports",

      "require",

      "process",

      "fetch",

      js
    )(
      out,

      k =>
        mocks[k.split("/").pop()] ??
        req(k),

      {
        env
      },

      send
    );

    return out;
  }

  for (
    const k of [
      "securityPolicy",

      "uploadShield",

      "malwareScanner",

      "fileQuarantine"
    ]
  ) {
    mocks[k] = load(
      "lib/" + k
    );
  }

  /* ========================================
     EXISTING PUBLIC PRODUCT IMAGE ACCESS
     ======================================== */

  const get = () =>
    load(
      "app/api/shop/images/[release]/[product]/route"
    ).GET(
      new Request(
        "https://example.org/?v=" +

        rows.get(
          "catalogue/item"
        ).imageId
      ),

      {
        params:
          Promise.resolve({
            release,

            product:
              "item"
          })
      }
    );

  /* ========================================
     EXISTING PRODUCT REMOVAL
     ======================================== */

  const remove = () =>
    load(
      "app/api/portal/products/route"
    ).POST(
      new Request(
        "https://example.org",

        {
          method:
            "POST",

          headers: {
            "Content-Type":
              "application/json"
          },

          body:
            JSON.stringify({
              project:
                "shop",

              version:
                rows.get(
                  "catalogue/item"
                ).version,

              publicationVersion:
                1,

              id:
                "item",

              release,

              confirm:
                true
            })
        }
      )
    );

  /* ========================================
     TEST CONTROL FUNCTIONS
     ======================================== */

  return {
    site,

    get,

    remove,

    db,

    rows,

    tx,

    frames,

    calls,

    env,

    ...mocks.malwareScanner,

    ...mocks.fileQuarantine,

    requireScan:
      () =>
        rows.set(
          "settings/websiteSecurity",

          {
            ...mocks.securityPolicy.defaults,

            version:
              1,

            requireScan:
              true
          }
        ),

    remote:
      v => {
        answer = v;

        Object.assign(
          env,

          {
            WEBSITE_SCANNER_MODE:
              "remote",

            WEBSITE_SCANNER_URL:
              "https://example.org/scan",

            WEBSITE_SCANNER_TOKEN:
              "test"
          }
        );
      },

    post:
      load(
        "app/api/portal/product-images/route"
      ).POST
  };
}

const raw =
  Buffer.from("example");

/* ==========================================
   TEST 1 — SCANNER OPERATING POLICY
   ========================================== */

test(
  "Off sends nothing and policy changes prevent unscanned writes",

  async () => {
    const s = setup();

    const item = await s.inspectFile(
      s.db,

      "buyer",

      "catalogue",

      raw
    );

    assert.equal(
      item.verdict,

      "disabled"
    );

    assert.equal(
      s.calls.length,

      0
    );

    s.requireScan();

    await assert.rejects(
      s.checkRelease(
        s.db,
        s.tx,
        item
      ),

      e => e.status === 503
    );

    await assert.rejects(
      s.inspectFile(
        s.db,

        "buyer",

        "catalogue",

        raw
      ),

      e => e.status === 503
    );

    assert.equal(
      s.rows.get(
        "shieldUploadEvents/event"
      ).decision,

      "blocked"
    );

    assert(
      !s.rows.has(
        "shieldQuarantine/catalogue-" +
        item.digest
      )
    );
  }
);

/* ==========================================
   TEST 2 — LOCAL SCANNER STREAM
   ========================================== */

test(
  "Local stream includes length, payload and terminator",

  async () => {
    const s = setup();

    s.env.WEBSITE_SCANNER_MODE =
      "local";

    assert.equal(
      await s.scanFile(raw),

      "unavailable"
    );

    s.env.WEBSITE_CLAMD_SOCKET =
      "/tmp/example.sock";

    assert.equal(
      await s.scanFile(raw),

      "clean"
    );

    assert.equal(
      s.frames[0].toString(),

      "zINSTREAM\0"
    );

    assert.equal(
      s.frames[1].readUInt32BE(),

      raw.length
    );

    assert.deepEqual(
      s.frames[2],

      raw
    );

    assert.equal(
      s.frames[3].readUInt32BE(),

      0
    );
  }
);

/* ==========================================
   TEST 3 — REMOTE SCANNER VALIDATION
   ========================================== */

test(
  "Unknown remote verdicts and digest mismatches fail closed",

  async () => {
    const s = setup();

    for (
      const answer of [
        "wrong",

        "unknown"
      ]
    ) {
      s.remote(answer);

      await assert.rejects(
        s.inspectFile(
          s.db,

          "buyer",

          "catalogue",

          raw
        ),

        e => e.status === 503
      );
    }
  }
);

/* ==========================================
   TEST 4 — FILE QUARANTINE
   ========================================== */

test(
  "Threat blocks repeat submissions and an earlier clean result",

  async () => {
    const s = setup();

    s.remote("clean");

    const item =
      await s.inspectFile(
        s.db,

        "buyer",

        "catalogue",

        raw
      );

    s.remote("threat");

    await assert.rejects(
      s.inspectFile(
        s.db,

        "buyer",

        "catalogue",

        raw
      ),

      e => e.status === 422
    );

    await assert.rejects(
      s.checkRelease(
        s.db,

        s.tx,

        item
      ),

      e => e.status === 422
    );

    await assert.rejects(
      s.inspectFile(
        s.db,

        "buyer",

        "catalogue",

        raw
      ),

      e => e.status === 422
    );

    assert.equal(
      s.calls.length,

      2
    );

    assert.equal(
      s.rows.get(
        "shieldQuarantine/catalogue-" +
        item.digest
      ).decision,

      "blocked"
    );
  }
);

/* ==========================================
   TEST 5 — ACTUAL IMAGE PROCESSING
   ========================================== */

test(
  "Product image route validates content, converts PNG and permits removal",

  async () => {
    const s = setup();

    const png = await sharp({
      create: {
        width:
          8,

        height:
          8,

        channels:
          3,

        background:
          "red"
      }
    })
      .png()
      .toBuffer();

    const run = (
      type,

      query = "version=1"
    ) =>
      s.post(
        new Request(
          "https://example.org/?project=shop&id=item&" +
          query,

          {
            method:
              "POST",

            headers: {
              "content-type":
                type
            },

            body:
              png
          }
        )
      );

    s.requireScan();

    /* Incorrect file type. */

    assert.equal(
      (
        await run("image/jpeg")
      ).status,

      400
    );

    /* Required scanner unavailable. */

    assert.equal(
      (
        await run("image/png")
      ).status,

      503
    );

    assert(
      !s.rows.has(
        "_productImages/item"
      )
    );

    /* Valid clean upload. */

    s.remote("clean");

    assert.equal(
      (
        await run("image/png")
      ).status,

      200
    );

    assert.equal(
      (
        await sharp(
          s.rows.get(
            "_productImages/item"
          ).bytes
        ).metadata()
      ).format,

      "webp"
    );

    /* Reject outdated product version. */

    assert.equal(
      (
        await run("image/png")
      ).status,

      409
    );

    /* Image deletion during scanner outage. */

    s.env.WEBSITE_SCANNER_MODE =
      "off";

    assert.equal(
      (
        await run(
          "image/png",

          "version=2&remove=true"
        )
      ).status,

      200
    );

    assert(
      !s.rows.has(
        "_productImages/item"
      )
    );
  }
);

/* ==========================================
   GENERATE REAL PRODUCT IMAGE
   ========================================== */

async function save(s) {
  const png = await sharp({
    create: {
      width:
        1250,

      height:
        220,

      channels:
        3,

      background:
        "blue"
    }
  })
    .png()
    .toBuffer();

  const res = await s.post(
    new Request(
      "https://example.org/?project=shop&id=item&version=1",

      {
        method:
          "POST",

        headers: {
          "Content-Type":
            "image/png"
        },

        body:
          png
      }
    )
  );

  assert.equal(
    res.status,

    200
  );
}

/* ==========================================
   TEST 6 — IMAGE PUBLICATION AND RESIZING
   ========================================== */

test(
  "Resize PNG and serve only current published images",

  async () => {
    const s = setup();

    await save(s);

    const res =
      await s.get();

    assert.equal(
      res.status,

      200
    );

    const meta = await sharp(
      Buffer.from(
        await res.arrayBuffer()
      )
    ).metadata();

    assert.equal(
      meta.format,

      "webp"
    );

    assert.equal(
      meta.width,

      960
    );

    s.site.publicCatalogue.enabled =
      false;

    assert.equal(
      (
        await s.get()
      ).status,

      404
    );
  }
);

/* ==========================================
   TEST 7 — HISTORICAL ORDER PRESERVATION
   ========================================== */

test(
  "Removing the last published product preserves historical orders",

  async () => {
    const s = setup();

    await save(s);

    assert.equal(
      (
        await s.remove()
      ).status,

      200
    );

    assert.equal(
      s.site.publicCatalogue.enabled,

      false
    );

    assert(
      !s.rows.has(
        "_productImages/item"
      )
    );

    assert(
      !s.rows.has(
        "catalogue/item"
      )
    );

    assert(
      s.rows.has(
        "orders/historical"
      )
    );
  }
);

/* ==========================================
   TEST 8 — CONCURRENT PRODUCT PROTECTION
   ========================================== */

test(
  "Changed publication version prevents removal",

  async () => {
    const s = setup();

    s.site.publicCatalogue.version++;

    assert.equal(
      (
        await s.remove()
      ).status,

      409
    );

    assert(
      s.rows.has(
        "catalogue/item"
      )
    );
  }
);
