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

function setup() {
  const rows = new Map();

  const env = {
    STOCKAI_OWNER_UID: "owner"
  };

  const snap = k => ({
    exists: rows.has(k),

    data: () => rows.get(k),

    get: f => rows.get(k)?.[f],

    updateTime: {
      seconds: 1,
      nanoseconds:
        rows.get(k)?.lastReview ? 2 : 1
    }
  });

  const ref = k => ({
    id: k,
    get: () => snap(k)
  });

  const tx = {
    get: r => snap(r.id),

    create: (r, v) =>
      rows.set(r.id, v),

    set: (r, v) =>
      rows.set(r.id, v),

    update: (r, v) =>
      Object.assign(
        rows.get(r.id),
        v
      ),

    delete: r =>
      rows.delete(r.id)
  };

  const db = {
    doc: ref,

    collection: k => ({
      doc: (id = "event") =>
        ref(k + "/" + id)
    }),

    runTransaction: fn =>
      fn(tx)
  };

  const user = {
    uid: "owner",
    role: "admin",
    db
  };

  const scanner = {
    scannerMode: () => "local",

    scanFile: async () =>
      "unavailable"
  };

  const mocks = {
    "server-only": {},

    identity: {
      identity: async () => user
    },

    malwareScanner: scanner
  };

  function load(path) {
    const code = ts.transpileModule(
      readFileSync(
        "src/" + path + ".ts",
        "utf8"
      ),
      {
        compilerOptions: {
          target: ts.ScriptTarget.ES2022,
          module: ts.ModuleKind.CommonJS
        }
      }
    ).outputText;

    const out = {};

    new Function(
      "exports",
      "require",
      "process",
      code
    )(
      out,
      k =>
        mocks[k.split("/").pop()] ??
          require(k),
      { env }
    );

    return out;
  }

  for (const k of [
    "uploadShield",
    "securityPolicy"
  ]) {
    mocks[k] = load("lib/" + k);
  }

  const post = (
    route,
    body,
    site = "same-origin"
  ) =>
    load(
      "app/api/admin/shield/" +
        route +
        "/route"
    ).POST(
      new Request(
        "https://example.org",
        {
          method: "POST",

          headers: {
            "content-type":
              "application/json",

            "sec-fetch-site": site
          },

          body: JSON.stringify(body)
        }
      )
    );

  return {
    rows,
    user,
    scanner,
    post,

    doc: load("lib/statementShield"),

    form: {
      ...mocks.securityPolicy.defaults,
      confirmed: true,
      note: "Review"
    }
  };
}

test(
  "Owner, origin, confirmation and limits are checked before writing",
  async () => {
    const {
      post,
      user,
      rows,
      form
    } = setup();

    user.uid = "other";

    assert.equal(
      (await post("policy", form)).status,
      403
    );

    user.uid = "owner";

    assert.equal(
      (
        await post(
          "policy",
          form,
          "cross-site"
        )
      ).status,
      403
    );

    assert.equal(
      (
        await post(
          "policy",
          {
            ...form,
            confirmed: false
          }
        )
      ).status,
      400
    );

    form.limits.images = 601;

    assert.equal(
      (await post("policy", form)).status,
      400
    );

    assert.equal(rows.size, 0);
  }
);

test(
  "Mandatory scanning requires clearance and saves one audited version",
  async () => {
    const {
      post,
      scanner,
      rows,
      form
    } = setup();

    form.requireScan = true;

    assert.equal(
      (await post("policy", form)).status,
      503
    );

    assert.equal(rows.size, 0);

    scanner.scanFile =
      async () => "clean";

    assert.equal(
      (await post("policy", form)).status,
      200
    );

    assert.equal(
      rows.get(
        "settings/websiteSecurity"
      ).requireScan,
      true
    );

    assert.equal(
      rows.get(
        "shieldPolicyAudit/event"
      ).before.version,
      0
    );

    assert.equal(
      (await post("policy", form)).status,
      409
    );
  }
);

test(
  "Concurrent policy update during scanner probe wins",
  async () => {
    const {
      post,
      scanner,
      rows,
      form
    } = setup();

    scanner.scanFile = async () => {
      const {
        mode,
        limits
      } = form;

      rows.set(
        "settings/websiteSecurity",
        {
          version: 1,
          mode,
          limits,
          requireScan: false
        }
      );

      return "clean";
    };

    assert.equal(
      (
        await post(
          "policy",
          {
            ...form,
            requireScan: true
          }
        )
      ).status,
      409
    );

    assert.equal(rows.size, 1);
  }
);

test(
  "Release needs confirmation and the latest reviewed version",
  async () => {
    const {
      post,
      rows
    } = setup();

    const digest = "a".repeat(64);

    const id = "bank-" + digest;

    const key = "shieldQuarantine/" + id;

    rows.set(key, {
      area: "bank",
      digest,
      decision: "blocked",
      actor: "staff",
      at: 1,
      reason: "Review"
    });

    const body = {
      id,
      version: "1:1",
      note: "Checked",
      action: "release"
    };

    assert.equal(
      (
        await post(
          "quarantine",
          body
        )
      ).status,
      400
    );

    assert.equal(
      (
        await post(
          "quarantine",
          {
            ...body,
            action: "keep"
          }
        )
      ).status,
      200
    );

    body.confirmed = true;

    assert.equal(
      (
        await post(
          "quarantine",
          body
        )
      ).status,
      409
    );

    assert.ok(rows.has(key));

    body.version = "1:2";

    assert.equal(
      (
        await post(
          "quarantine",
          body
        )
      ).status,
      200
    );

    assert.ok(!rows.has(key));

    assert.ok(
      rows.get(
        "shieldQuarantineAudit/event"
      ).previousReview
    );
  }
);

test(
  "CSV accepts debits and rejects misleading references and invalid dates",
  async () => {
    const {
      doc
    } = setup();

    const csv =
      "date,reference,amount\r\n2026-12-01,Sale,-12.30";

    const file = new File(
      [csv],
      "bank.csv",
      {
        type: "text/csv"
      }
    );

    assert.equal(
      (
        await doc.screenStatement(file)
      ).csv,
      csv
    );

    for (const value of [
      "＝Sale",
      "\u200bSale",
      "@Sale",
      ""
    ]) {
      assert.throws(() =>
        doc.checkRows(
          csv.replace("Sale", value)
        )
      );
    }

    assert.throws(() =>
      doc.checkRows(
        csv.replace(
          "12-01",
          "02-30"
        )
      )
    );

    await assert.rejects(
      doc.screenStatement(
        file,
        async () => "unknown"
      ),
      /clearance/
    );
  }
);

test(
  "PDF screening rejects restricted names and invalid offsets",
  async () => {
    const {
      doc
    } = setup();

    const pdf = (name, n) =>
      new File(
        [
          "%PDF-1.7\n" +
            name +
            "\nstartxref\n" +
            n +
            "\n%%EOF"
        ],
        "bank.pdf"
      );

    await assert.rejects(
      doc.screenStatement(
        pdf("/FileAttachment", 9)
      ),
      /Restricted/
    );

    await assert.rejects(
      doc.screenStatement(
        pdf("", 999)
      ),
      /incomplete/
    );
  }
);
