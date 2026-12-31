import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createHash } from "node:crypto";
import * as util from "node:util";
import * as net from "node:net";
import ts from "typescript";

/* ==========================================
   STOCKAI-PRO WEBSITE ENGINE
   CUSTOMER JOURNEY REGRESSION TESTS
   ========================================== */

const hash = (x) =>
  createHash("sha256")
    .update(x)
    .digest("hex");

/* ==========================================
   LOAD APPLICATION MODULES
   ========================================== */

function moduleAt(path, deps, fetch) {
  const exports = {};

  const code = ts.transpileModule(
    readFileSync(
      new URL(
        "../src/" + path + ".ts",
        import.meta.url,
      ),
      "utf8",
    ),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,

        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;

  runInNewContext(code, {
    exports,

    require: (k) => deps[k],

    URL,

    Response,

    URLSearchParams,

    AbortSignal,

    process: {
      env: {
        STOCKAI_PUBLIC_DNS_IPS:
          "192.0.2.1",

        STOCKAI_HTTPS_EDGE_IPS:
          "192.0.2.1",
      },
    },

    fetch,
  });

  return exports;
}

/* ==========================================
   SIMULATED WEBSITE DOMAIN
   ========================================== */

const host = "sample.co.za";

const txt =
  "stockai-verify=" + "a".repeat(48);

const ip = "192.0.2.1";

const api = moduleAt(
  "lib/domainsRegistrar",

  {
    "node:net": net,
  },
);

/* ==========================================
   TEST 1
   MANAGED DNS RECORD PRESERVATION
   ========================================== */

test(
  "managed DNS preserves mail records, creates website addresses first and skips verified entries",
  () => {
    /* EXISTING CUSTOMER EMAIL RECORD */

    const records = [
      {
        type: "MX",

        name: host,

        content: "mail." + host,
      },
    ];

    const remaining = () =>
      api.missingRecords(
        host,

        txt,

        records,

        [ip],

        [ip],
      );

    /* WEBSITE AND VERIFICATION RECORDS */

    assert.equal(
      remaining().length,
      2,
    );

    /* ADD WEBSITE ADDRESS */

    records.push(
      remaining()[0],
    );

    /* OWNERSHIP VERIFICATION REMAINS */

    assert.equal(
      remaining()[0].type,
      "TXT",
    );

    /* ADD VERIFICATION RECORD */

    records.push(
      remaining()[0],
    );

    /* NO DUPLICATE RECORDS REQUIRED */

    assert.equal(
      remaining().length,
      0,
    );
  },
);

/* ==========================================
   TEST 2
   DNS CONFLICT PROTECTION
   ========================================== */

test(
  "DNS conflicts and unauthorized destinations stop writes",
  () => {
    for (const row of [
      {
        type: "A",

        name: host,

        content: "192.0.2.2",
      },

      {
        type: "CNAME",

        name: host,

        content: "other.example",
      },

      {
        type: "TXT",

        name: "_stockai." + host,

        content: "another claim",
      },
    ]) {
      assert.throws(() =>
        api.missingRecords(
          host,

          txt,

          [row],

          [ip],

          [ip],
        ),
      );
    }

    /* REJECT UNAUTHORISED DESTINATIONS */

    assert.throws(() =>
      api.missingRecords(
        host,

        txt,

        [],

        [ip],

        [],
      ),
    );
  },
);

/* ==========================================
   TEST 3
   REGISTRAR DNS ENTRY CREATION
   ========================================== */

test(
  "registrar requests append a single missing entry without replacing the DNS zone",
  async () => {
    const calls = [];

    const now = Date.now();

    /* SIMULATED REGISTRAR RESPONSES */

    const replies = [
      {
        strDomainName: host,

        strStatus: "ok",

        strDns: 1,

        intCrDate:
          Math.floor(now / 1000),

        intExDate:
          Math.floor(now / 1000) +
          86400,
      },

      {
        arrRecords: [],
      },

      {},
    ];

    const provider = moduleAt(
      "lib/domainsRegistrar",

      {
        "node:net": net,
      },

      async (url, options) => {
        calls.push({
          url,

          options,
        });

        return {
          ok: true,

          json: async () => ({
            intReturnCode: 1,

            ...replies.shift(),
          }),
        };
      },
    );

    /* START DNS SYNCHRONISATION */

    assert.equal(
      await provider.syncDomain(
        host,

        now,

        "mock",

        txt,
      ),

      "propagating",
    );

    /* VERIFY REGISTRAR ENDPOINT */

    assert.equal(
      calls[2].url,

      "https://api.domains.co.za/api/domain/dns/entry",
    );

    /* VERIFY WEBSITE IP ADDRESS */

    assert.equal(
      calls[2].options.body.get(
        "content",
      ),

      ip,
    );

    /* VERIFY DNS CREATION METHOD */

    assert.equal(
      calls[2].options.method,
      "POST",
    );
  },
);

/* ==========================================
   CUSTOMER WEBSITE DELIVERY ENVIRONMENT
   ========================================== */

function journey() {
  const uid = "owner";

  const job =
    "brief-" + "b".repeat(64);

  const receipt = "approved";

  const digest = "paid";

  const reference = "ref";

  const mode = "live";

  const amount = 49900;

  /* ========================================
     PROJECT IDENTIFICATION
     ======================================== */

  const project =
    "project-" +
    hash(
      JSON.stringify([
        uid,

        job,

        mode,
      ]),
    );

  const reviewId = hash(
    JSON.stringify([
      mode,

      uid,

      project,

      job,

      receipt,
    ]),
  );

  const identity = {
    owner: uid,

    project,

    job,

    reviewId,
  };

  const target = {
    ...identity,

    host,

    digest: "source",
  };

  /* ========================================
     WEBSITE HOSTING SESSION
     ======================================== */

  const session = hash("runner");

  const now = Date.now();

  const validUntil = now + 50000;

  const binding = {
    session,

    receipt,

    paymentDigest: digest,

    keyVersion: 1,

    target,

    httpsStarted: now,
  };

  /* ========================================
     CUSTOMER WEBSITE AGREEMENT
     ======================================== */

  const a = {
    owner: uid,

    terms: {
      id: job,

      mode,

      engine: "website",

      domain: "existing",

      price: amount,

      registration: {
        host,
      },
    },

    approval: {
      reviewId,

      receipt,
    },

    receipt: {
      project,

      price: amount,
    },

    paymentStatus: "verified",

    paymentReference: reference,

    digest,
  };

  /* ========================================
     VERIFIED WEBSITE PAYMENT
     ======================================== */

  const p = {
    uid,

    id: job,

    project,

    mode,

    amount,

    state: "verified",

    reference,

    digest,

    verifiedAt:
      now - 80000,
  };

  /* ========================================
     DOMAIN REGISTRATION STATUS
     ======================================== */

  const registration = {
    owner: uid,

    reference,

    registration: {
      host,
    },

    managed: true,

    status: "awaiting_details",
  };

  /* ========================================
     HTTPS TRANSPORT READINESS
     ======================================== */

  const https = {
    state: "transport_ready",

    session,

    validUntil,

    started: now,

    target,
  };

  /* ========================================
     LIVE WEBSITE RELEASE
     ======================================== */

  const live = {
    state: "live",

    reviewId,

    validUntil,

    url: "https://" + host + "/",

    binding,
  };

  /* ========================================
     DOMAIN OWNERSHIP
     ======================================== */

  const domain = {
    ...identity,

    host,

    state: "pending_dns",
  };

  /* ========================================
     WEBSITE PRODUCTION RECORDS
     ======================================== */

  const facts = [
    /* APPROVED CUSTOMER PREVIEW */

    {
      ...identity,

      mode,

      receipt,

      state: "approved",
    },

    /* VERIFIED PRODUCTION PAYMENT */

    {
      ownerUid: uid,

      reviewId,

      approvedReceipt: receipt,

      status: "paid",

      mode,

      amount,

      digest,

      paymentReference: reference,
    },

    /* PRODUCTION VALIDATION */

    {
      status: "production_checks_passed",
    },

    {},

    {},

    /* WEBSITE CONVERSION */

    {
      status: "converted_checks_passed",

      digest: "source",
    },

    /* HOSTING PROVISIONING */

    {
      spec: target,

      hostname: host,

      expectedKeyVersion: 1,

      status: "awaiting_dns",
    },

    /* DOMAIN VERIFICATION */

    domain,

    /* PRIVATE WEBSITE RUNTIME */

    {
      state: "private_running",

      token: "runner",

      leaseUntil: validUntil,

      heartbeat: now,

      plan: {
        target,
      },
    },

    /* HTTPS VERIFICATION */

    https,

    /* ROUTE VERIFICATION */

    {
      state: "route_verified",

      binding,

      validUntil,
    },

    /* LIVE WEBSITE */

    live,

    /* REGISTRAR STATUS */

    registration,
  ];

  /* ========================================
     SIMULATED FIRESTORE SNAPSHOT
     ======================================== */

  const snap = (d) => ({
    exists: !!d,

    data: () => d,

    get: (k) =>
      k.split(".").reduce(
        (v, key) => v?.[key],

        d,
      ),
  });

  /* ========================================
     SIMULATED DATABASE
     ======================================== */

  const db = {
    doc: (k) => k,

    runTransaction: (fn) =>
      fn({
        getAll: (...refs) =>
          (
            refs.length === 4
              ? [
                  a,

                  p,

                  {},

                  {
                    core: true,

                    website: true,
                  },
                ]
              : facts
          ).map(snap),
      }),
  };

  /* ========================================
     LOAD WEBSITE BUILD STATUS SERVICE
     ======================================== */

  const service = moduleAt(
    "app/api/portal/website-build-status/route",

    {
      "node:util": util,

      "@/lib/identity": {
        identity: () => ({
          uid,

          role: "customer",

          db,
        }),
      },

      "@/lib/productionAccess": {
        AccessDenied: Error,

        checkAccount: () => true,
      },

      "@/lib/previewAccess.mjs": {
        hash,
      },
    },
  );

  return {
    p,

    registration,

    domain,

    https,

    live,

    read: async () =>
      service.GET(
        new Request(
          "https://example.org/?id=" +
            job,
        ),
      ),
  };
}

/* ==========================================
   TEST 4
   CUSTOMER WEBSITE BUILD PROGRESS
   AND LIVE WEBSITE HANDOVER
   ========================================== */

test(
  "paid registration waits for details, ownership, HTTPS and the exact live binding",
  async () => {
    const f = journey();

    const read = async () =>
      (await f.read()).json();

    /* AWAIT CUSTOMER DOMAIN INFORMATION */

    assert.equal(
      (await read()).state,

      "action_required",
    );

    /* DOMAIN REGISTRATION COMPLETED */

    f.registration.status =
      "registered";

    assert.equal(
      (await read()).stage,

      "dns",
    );

    /* DOMAIN OWNERSHIP VERIFIED */

    f.domain.state = "verified";

    /* SIMULATE EXPIRED HTTPS VERIFICATION */

    f.https.validUntil = 1;

    assert.equal(
      (await read()).progress,

      90,
    );

    /* RESTORE HTTPS VERIFICATION */

    f.https.validUntil =
      Date.now() + 40000;

    /* SIMULATE INCORRECT LIVE ADDRESS */

    f.live.url =
      "https://another.example/";

    assert.equal(
      (await read()).progress,

      98,
    );

    /* VERIFY CORRECT LIVE WEBSITE */

    f.live.url =
      "https://" + host + "/";

    assert.equal(
      (await read()).progress,

      100,
    );

    /* PREVENT EXPIRED WEBSITE HANDOVER */

    f.live.validUntil = 1;

    assert.equal(
      (await read()).url,

      null,
    );
  },
);

/* ==========================================
   TEST 5
   UNPAID WEBSITE HANDOVER PROTECTION
   ========================================== */

test(
  "test or missing payments cannot view a production handover",
  async () => {
    const f = journey();

    /* TEST PAYMENT */

    f.p.mode = "test";

    assert.equal(
      (await f.read()).status,

      403,
    );

    /* OUTSTANDING LIVE PAYMENT */

    f.p.mode = "live";

    f.p.state = "pending";

    assert.equal(
      (await f.read()).status,

      403,
    );
  },
);
