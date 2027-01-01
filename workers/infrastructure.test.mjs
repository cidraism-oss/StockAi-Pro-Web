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

const config =
  "settings/coreEngines";

const form = {
  service: "localAI",

  enabled: true,

  version: 0,

  impact: ["localAI"],

  reason: "capacity",

  confirmed: true
};

function setup() {
  const rows = new Map([
    [
      config,

      {
        website: true,
        externalAI: true
      }
    ]
  ]);

  const env = {
    STOCKAI_OWNER_UID:
      "owner",

    WEBSITE_LOCAL_AI_URL:
      "https://example.org",

    WEBSITE_LOCAL_AI_MODEL:
      "demo",

    WEBSITE_LOCAL_AI_TOKEN:
      "private-token"
  };

  const snap = k => ({
    get: x =>
      rows.get(k)?.[x],

    data: () =>
      rows.get(k)
  });

  const ref = k => ({
    id: k,

    set: v =>
      rows.set(k, v)
  });

  const tx = {
    get: r =>
      snap(r.id),

    getAll: (...refs) =>
      refs.map(
        r => snap(r.id)
      ),

    set: (r, v, o) =>
      rows.set(
        r.id,

        o?.merge
          ? {
              ...rows.get(r.id),
              ...v
            }
          : v
      ),

    create: (r, v) => {
      assert.ok(
        !rows.has(r.id)
      );

      rows.set(r.id, v);
    }
  };

  const db = {
    doc: ref,

    runTransaction: f => f(tx),

    collection: k => ({
      doc: (
        id = "attempt"
      ) =>
        ref(k + "/" + id),

      orderBy: () => ({
        limit: () => ({
          get: () => ({
            docs: [
              ...rows.keys()
            ]
              .filter(
                x =>
                  x.startsWith(k + "/")
              )
              .map(snap)
          })
        })
      })
    })
  };

  const user = {
    uid: "owner",
    role: "admin",
    db
  };

  const calls = [];

  const answer = {
    service: "localAI",
    ready: true,
    model: "demo"
  };

  const send = async (
    url,
    opt
  ) => {
    calls.push({
      url: String(url),
      opt
    });

    return opt.method === "HEAD"
      ? new Response(null)
      : Response.json(answer);
  };

  const mocks = {
    "server-only": {},

    identity: {
      identity: async () => user
    }
  };

  function load(path) {
    const code = ts.transpileModule(
      readFileSync(
        "src/" + path + ".ts",
        "utf8"
      ),

      {
        compilerOptions: {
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
      code
    )(
      out,

      k =>
        mocks[
          k.split("/").pop()
        ] ?? require(k),

      { env },

      send
    );

    return out;
  }

  for (const k of [
    "uploadShield",
    "infrastructure",
    "infrastructureSecrets",
    "infrastructureChecks",
    "infrastructureAudit",
    "infrastructureProbes"
  ]) {
    mocks[k] =
      load("lib/" + k);
  }

  const api = load(
    "app/api/admin/infrastructure/route"
  );

  const check = load(
    "app/api/admin/infrastructure/check/route"
  );

  const call = (
    body,
    route = api,
    site = "same-origin"
  ) =>
    route[
      body ? "POST" : "GET"
    ](
      new Request(
        "https://example.org",

        {
          method:
            body ? "POST" : "GET",

          headers: {
            "Content-Type":
              "application/json",

            "sec-fetch-site":
              site
          },

          body: body
            ? JSON.stringify(body)
            : undefined
        }
      )
    );

  const probe = async service =>
    (
      await (
        await call(
          { service },
          check
        )
      ).json()
    ).passed;

  return {
    rows,
    env,
    user,
    calls,
    answer,
    check,
    call,
    probe
  };
}

test(
  "Only the owner may check a configured service",

  async () => {
    const {
      user,
      call,
      check,
      calls
    } = setup();

    const b = {
      service: "localAI"
    };

    user.uid = "other";

    assert.equal(
      (
        await call(b, check)
      ).status,

      403
    );

    user.uid = "owner";

    assert.equal(
      (
        await call(
          b,
          check,
          "cross-site"
        )
      ).status,

      403
    );

    assert.equal(
      (
        await call(
          {
            ...b,
            url: "extra"
          },
          check
        )
      ).status,

      400
    );

    assert.equal(
      calls.length,
      0
    );
  }
);

test(
  "Model verification, expiry, rotation and version conflicts",

  async () => {
    const {
      call,
      probe,
      answer,
      env,
      rows,
      calls
    } = setup();

    assert.equal(
      (await call(form)).status,
      409
    );

    answer.model = "different";

    assert.equal(
      await probe("localAI"),
      false
    );

    answer.model = "demo";

    assert.equal(
      await probe("localAI"),
      true
    );

    assert.equal(
      calls[0].url,
      "https://example.org/health"
    );

    assert.equal(
      calls[0].opt.redirect,
      "error"
    );

    rows.get(
      "websiteInfrastructureChecks/localAI"
    ).at -= 960000;

    assert.equal(
      (await call(form)).status,
      409
    );

    await probe("localAI");

    env.WEBSITE_LOCAL_AI_TOKEN =
      "changed";

    assert.equal(
      (await call(form)).status,
      409
    );

    await probe("localAI");

    assert.equal(
      (await call(form)).status,
      200
    );

    assert.equal(
      (await call(form)).status,
      409
    );

    assert.equal(
      rows.get(config).externalAI,
      true
    );

    const view = await (
      await call()
    ).json();

    assert.equal(
      view.history.length,
      1
    );

    assert.equal(
      view.enabled.localAI,
      true
    );

    assert.ok(
      !JSON.stringify(view).includes(
        "private-token"
      )
    );
  }
);

test(
  "Storage uses a signed HEAD and backup checks remain local",

  async () => {
    const {
      env,
      probe,
      calls,
      call
    } = setup();

    Object.assign(
      env,
      {
        WEBSITE_S3_URL:
          "https://example.org",

        WEBSITE_S3_BUCKET:
          "demo-bucket",

        WEBSITE_S3_REGION:
          "test-1",

        WEBSITE_S3_ACCESS_KEY:
          "demo",

        WEBSITE_S3_SECRET_KEY:
          "dummy",

        WEBSITE_BACKUP_KEY:
          "ab".repeat(32)
      }
    );

    assert.equal(
      await probe("storage"),
      true
    );

    assert.equal(
      calls[0].opt.method,
      "HEAD"
    );

    assert.match(
      calls[0].opt.headers.Authorization,
      /^AWS4-HMAC-SHA256 /
    );

    assert.equal(
      await probe("backups"),
      true
    );

    assert.equal(
      calls.length,
      1
    );

    assert.equal(
      (
        await call({
          ...form,

          service: "backups",

          impact: ["backups"]
        })
      ).status,

      409
    );
  }
);

test(
  "Storage shutdown requires confirmation of all dependent switches",

  async () => {
    const {
      rows,
      call
    } = setup();

    Object.assign(
      rows.get(config),

      {
        websiteOffsiteStorage:
          true,

        websiteOffsiteBackups:
          true,

        websiteDatabaseReplica:
          true
      }
    );

    const off = {
      ...form,

      service: "storage",

      enabled: false,

      impact: ["storage"]
    };

    assert.equal(
      (await call(off)).status,
      409
    );

    off.impact.push(
      "backups",
      "replica"
    );

    assert.equal(
      (await call(off)).status,
      200
    );

    assert.equal(
      rows.get(config)
        .websiteDatabaseReplica,

      false
    );

    assert.equal(
      rows.get(config)
        .websiteOffsiteBackups,

      false
    );

    assert.equal(
      rows.get(config).website,
      true
    );
  }
);
