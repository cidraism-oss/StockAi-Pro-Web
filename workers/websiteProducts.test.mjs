import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import sharp from "sharp";
import { createHash } from "node:crypto";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   PRODUCT MANAGEMENT REGRESSION TESTS
   ========================================== */

const release = "c".repeat(64);

const product = "item";

const project = "site";

const uid = "owner";

/* ==========================================
   LOAD ACTUAL APPLICATION ROUTES
   ========================================== */

const source = (path) =>
  ts.transpileModule(
    readFileSync(
      new URL(
        "../src/app/api/" + path + "/route.ts",
        import.meta.url,
      ),
      "utf8",
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    },
  ).outputText;

const upload = source(
  "portal/product-images",
);

const remove = source(
  "portal/products",
);

const download = source(
  "shop/images/[release]/[product]",
);

/* ==========================================
   ISOLATED TEST ENVIRONMENT
   ========================================== */

function setup() {
  const site = {
    owner: uid,
    project,

    publicCatalogue: {
      productIds: [product],
      enabled: true,
      version: 1,
    },
  };

  const item = {
    version: 1,
  };

  const env = {
    activeReviewId: release,
  };

  /* SIMULATED DATABASE RECORDS */

  const rows = new Map([
    ["root", env],

    ["root/catalogue/item", item],

    [
      "coreWebsiteConversionPlans/" + release,
      site,
    ],

    [
      "root/orders/historical",
      {
        amount: 5,
      },
    ],
  ]);

  /* SIMULATED DOCUMENT REFERENCES */

  const doc = (path) => ({
    path,

    collection: (name) => ({
      doc: (id) =>
        doc(path + "/" + name + "/" + id),
    }),
  });

  /* SIMULATED DOCUMENT SNAPSHOTS */

  const snap = (ref) => ({
    exists: rows.has(ref.path),

    get: (k) => rows.get(ref.path)?.[k],
  });

  /* SIMULATED FIRESTORE TRANSACTIONS */

  const db = {
    doc,

    runTransaction: (fn) =>
      fn({
        get: snap,

        getAll: (...refs) =>
          refs.map(snap),

        set: (ref, value) =>
          rows.set(ref.path, value),

        update: (ref, value) =>
          Object.assign(
            rows.get(ref.path),
            value,
          ),

        create: (ref, value) =>
          rows.set(ref.path, value),

        delete: (ref) =>
          rows.delete(ref.path),
      }),
  };

  /* SIMULATED VALIDATION ERRORS */

  class Blocked extends Error {
    constructor(m, status = 400) {
      super(m);

      this.status = status;
    }
  }

  /* ========================================
     APPLICATION DEPENDENCIES
     ======================================== */

  const deps = {
    sharp,

    "@/lib/identity": {
      identity: () => ({
        db,
        uid,
        role: "customer",
      }),
    },

    "@/lib/projectFinance": {
      safeId: Boolean,
    },

    "@/lib/productionAccess": {
      productionAccess: () => ({
        root: doc("root"),
      }),

      AccessDenied: Error,
    },

    "@/lib/store": {
      database: () => db,
    },

    "firebase-admin/firestore": {
      FieldValue: {
        serverTimestamp: () => 0,
        delete: () => undefined,
      },
    },

    "@/lib/uploadShield": {
      Blocked,

      readJson: (req) => req.json(),

      readBody: async (req) =>
        Buffer.from(
          await req.arrayBuffer(),
        ),

      fingerprint: (b) =>
        createHash("sha256")
          .update(b)
          .digest("hex"),
    },
  };

  /* ========================================
     EXECUTE APPLICATION CODE
     ======================================== */

  function load(code) {
    const exports = {};

    runInNewContext(code, {
      exports,

      require: (k) => deps[k],

      Buffer,
      URL,
      Response,
      Uint8Array,
    });

    return exports;
  }

  /* ========================================
     GENERATE TEST REQUESTS
     ======================================== */

  const request = (
    url,
    data,
    type = "application/json",
  ) =>
    new Request(
      "https://example.org/" + url,
      {
        method: "POST",

        body: data,

        headers: {
          "Content-Type": type,
        },
      },
    );

  /* ========================================
     AVAILABLE TEST OPERATIONS
     ======================================== */

  return {
    site,

    item,

    rows,

    /* PRODUCT IMAGE UPLOAD */

    save: (bytes, type = "image/png") =>
      load(upload).POST(
        request(
          "?project=site&id=item&version=1",
          bytes,
          type,
        ),
      ),

    /* PUBLIC PRODUCT IMAGE RETRIEVAL */

    get: () =>
      load(download).GET(
        new Request(
          "https://example.org/?v=" +
            item.imageId,
        ),
        {
          params: Promise.resolve({
            release,
            product,
          }),
        },
      ),

    /* PRODUCT REMOVAL */

    remove: () =>
      load(remove).POST(
        request(
          "",
          JSON.stringify({
            project,

            version: item.version,

            publicationVersion: 1,

            id: product,

            release,

            confirm: true,
          }),
        ),
      ),
  };
}

/* ==========================================
   GENERATE REAL TEST IMAGE
   ========================================== */

const photo = await sharp({
  create: {
    width: 1250,
    height: 220,
    channels: 3,
    background: "blue",
  },
})
  .png()
  .toBuffer();

/* ==========================================
   TEST 1
   IMAGE PROCESSING AND PUBLICATION
   ========================================== */

test(
  "resize real PNG files and only serve current published images",
  async () => {
    const f = setup();

    assert.equal(
      (await f.save(photo)).status,
      200,
    );

    const res = await f.get();

    assert.equal(res.status, 200);

    const info = await sharp(
      Buffer.from(
        await res.arrayBuffer(),
      ),
    ).metadata();

    /* VERIFY WEBP CONVERSION */

    assert.equal(
      info.format,
      "webp",
    );

    /* VERIFY AUTOMATIC IMAGE RESIZING */

    assert.equal(
      info.width,
      960,
    );

    /* DISABLE PUBLIC CATALOGUE */

    f.site.publicCatalogue.enabled = false;

    /* IMAGE MUST NO LONGER BE AVAILABLE */

    assert.equal(
      (await f.get()).status,
      404,
    );
  },
);

/* ==========================================
   TEST 2
   FILE TYPE AND VERSION VALIDATION
   ========================================== */

test(
  "reject incorrect file type and stale updates",
  async () => {
    const f = setup();

    /* REJECT INCORRECT IMAGE TYPE */

    assert.equal(
      (
        await f.save(
          photo,
          "image/jpeg",
        )
      ).status,
      400,
    );

    /* ACCEPT VALID IMAGE */

    assert.equal(
      (await f.save(photo)).status,
      200,
    );

    /* REJECT OUTDATED PRODUCT VERSION */

    assert.equal(
      (await f.save(photo)).status,
      409,
    );
  },
);

/* ==========================================
   TEST 3
   PRODUCT REMOVAL AND ORDER RETENTION
   ========================================== */

test(
  "removing the last published item preserves historical orders",
  async () => {
    const f = setup();

    await f.save(photo);

    assert.equal(
      (await f.remove()).status,
      200,
    );

    /* DISABLE EMPTY CATALOGUE */

    assert.equal(
      f.site.publicCatalogue.enabled,
      false,
    );

    /* REMOVE ASSOCIATED IMAGE */

    assert.equal(
      f.rows.has(
        "root/_productImages/item",
      ),
      false,
    );

    /* REMOVE PRODUCT RECORD */

    assert.equal(
      f.rows.has(
        "root/catalogue/item",
      ),
      false,
    );

    /* PRESERVE HISTORICAL PURCHASES */

    assert.equal(
      f.rows.has(
        "root/orders/historical",
      ),
      true,
    );
  },
);

/* ==========================================
   TEST 4
   CONCURRENT PRODUCT UPDATE PROTECTION
   ========================================== */

test(
  "changed publication version prevents removal",
  async () => {
    const f = setup();

    f.site.publicCatalogue.version++;

    /* REJECT CONFLICTING REMOVAL */

    assert.equal(
      (await f.remove()).status,
      409,
    );

    /* PRESERVE EXISTING PRODUCT */

    assert.equal(
      f.rows.has(
        "root/catalogue/item",
      ),
      true,
    );
  },
);
