import test from "node:test";

import assert from "node:assert/strict";

import fs from "node:fs";

import {
  createRequire
} from "node:module";

import ts from "typescript";

const req = createRequire(
  import.meta.url
);

/* ==========================================
   CONTROLLED TEST CLOCK
   ========================================== */

let now = Date.now();

let otp;

/* ==========================================
   SIMULATED FIREBASE USER
   ========================================== */

const user = {
  uid: "jim",

  email: "jim@example.org",

  email_verified: true,

  auth_time: Math.floor(now / 1000),

  firebase: {}
};

/* ==========================================
   SIMULATED FIRESTORE DATABASE
   ========================================== */

const rows = new Map();

const tx = {
  get: r => r.get(),

  getAll: (...a) =>
    a.map(r => r.get()),

  delete: r =>
    rows.delete(r.id),

  set: (r, v) =>
    rows.set(r.id, v),

  create: (r, v) => {
    assert(!rows.has(r.id));

    rows.set(r.id, v);
  },

  update: (r, v) =>
    Object.assign(
      rows.get(r.id),
      v
    ),

  commit() {}
};

const db = {
  collection: k => ({
    doc: id => ({
      id: k + "/" + id,

      get: () => ({
        exists:
          rows.has(k + "/" + id),

        data: () =>
          rows.get(k + "/" + id),

        get: x =>
          rows.get(k + "/" + id)?.[x]
      })
    })
  }),

  runTransaction: fn => fn(tx),

  batch: () => tx
};

/* ==========================================
   SIMULATED SERVER DEPENDENCIES
   ========================================== */

const m = {
  "server-only": {},

  store: {
    database: () => db
  },

  app: {
    getApp: () => ({})
  },

  auth: {
    getAuth: () => ({
      verifyIdToken: async (
        token,
        revoke
      ) => {
        assert(revoke);

        return user;
      }
    })
  }
};

/* Test-only configuration. */

Object.assign(
  process.env,
  {
    VERIFICATION_SECRET:
      "z".repeat(45),

    RESEND_API_KEY:
      "test",

    RESEND_FROM:
      "test",

    VERIFICATION_EMAIL_DAILY_LIMIT:
      "60"
  }
);

/* ==========================================
   LOAD ACTUAL TYPESCRIPT IMPLEMENTATIONS
   ========================================== */

function load(file) {
  const src = fs.readFileSync(
    "src/" + file + ".ts",
    "utf8"
  );

  const js = ts.transpileModule(
    src,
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
    "fetch",
    "Date",
    js
  )(
    out,

    k =>
      m[k.split("/").pop()] ??
      req(k),

    async (url, opt) => {
      const data = JSON.parse(
        opt.body
      );

      assert.equal(
        data.to[0],
        user.email
      );

      otp =
        data.text.match(/\d{6}/)[0];

      return Response.json({
        id: "ok"
      });
    },

    class extends Date {
      static now() {
        return now;
      }
    }
  );

  return out;
}

/* ==========================================
   LOAD VERIFICATION SERVICES
   ========================================== */

for (
  const n of [
    "uploadShield",
    "verificationDelivery",
    "identity"
  ]
) {
  m[n] = load("lib/" + n);
}

const post = load(
  "app/api/account/verification/route"
).POST;

/* ==========================================
   SIMULATED BROWSER REQUESTS
   ========================================== */

const request = (
  cookie,
  action,
  code
) =>
  new Request(
    "https://test.org/api/account/verification",
    {
      method: "POST",

      headers: {
        cookie,

        authorization:
          "Bearer test",

        "Content-Type":
          "application/json",

        "sec-fetch-site":
          "same-origin",

        "x-vercel-forwarded-for":
          "127.0.0.1"
      },

      body: JSON.stringify({
        action,
        code
      })
    }
  );

const who = c =>
  m.identity.identity(
    request(c, "status")
  );

const call = async (
  cookie,
  action,
  status,
  code
) => {
  const res = await post(
    request(
      cookie,
      action,
      code
    )
  );

  assert.equal(
    res.status,
    status,
    JSON.stringify(
      await res.json()
    )
  );

  return res;
};

/* ==========================================
   PORTAL VERIFICATION REGRESSION TEST
   ========================================== */

test(
  "Portal sessions",

  async () => {
    /* No session must mean no access. */

    assert.equal(
      await who(""),
      null
    );

    const send = async () => {
      const r = await call(
        "",
        "send",
        200
      );

      const c = r.cookies.get(
        "__Host-stockai-code"
      );

      assert(
        c.secure &&
        c.httpOnly
      );

      return c.name + "=" + c.value;
    };

    let cookie = await send();

    /* Missing browser challenge. */

    await call(
      "",
      "confirm",
      422,
      otp
    );

    /* Resend cooldown. */

    await call(
      "",
      "send",
      429
    );

    const wrong =
      otp === "000000"
        ? "111111"
        : "000000";

    /* Exhaust permitted attempts. */

    for (
      let i = 0;
      i < 5;
      i++
    ) {
      await call(
        cookie,
        "confirm",
        422,
        wrong
      );
    }

    await call(
      cookie,
      "confirm",
      422,
      otp
    );

    /* Expired verification code. */

    now += 61000;

    cookie = await send();

    now += 601000;

    await call(
      cookie,
      "confirm",
      422,
      otp
    );

    /* Successful verification. */

    cookie = await send();

    const response = await call(
      cookie,
      "confirm",
      200,
      otp
    );

    const sess =
      response.cookies.get(
        m.identity.sessionCookie
      );

    assert(
      sess.secure &&
      sess.httpOnly &&
      sess.sameSite === "strict"
    );

    const c =
      sess.name + "=" + sess.value;

    /* Prevent challenge replay. */

    await call(
      cookie,
      "confirm",
      422,
      otp
    );

    assert.equal(
      (await who(c)).uid,
      "jim"
    );

    /* Account switching. */

    user.uid = "alice";

    assert.equal(
      await who(c),
      null
    );

    user.uid = "jim";

    /* Authentication time changes. */

    user.auth_time++;

    assert.equal(
      await who(c),
      null
    );

    user.auth_time--;

    /* Restricted customer. */

    rows.set(
      "shieldRestrictions/jim",
      {
        actor: "jim",
        until: now + 1000
      }
    );

    assert.equal(
      await who(c),
      null
    );

    rows.delete(
      "shieldRestrictions/jim"
    );

    /* Customer session expiry. */

    const saved = now;

    now += 28800001;

    assert.equal(
      await who(c),
      null
    );

    now = saved;

    /* Server-side logout. */

    await call(
      c,
      "logout",
      200
    );

    assert.equal(
      await who(c),
      null
    );

    /* Administrator verification. */

    now += 61000;

    user.role = "admin";

    user.auth_time =
      Math.floor(now / 1000);

    cookie = await send();

    const admin = (
      await call(
        cookie,
        "confirm",
        200,
        otp
      )
    ).cookies.get(
      m.identity.sessionCookie
    );

    const ac =
      admin.name + "=" + admin.value;

    assert.equal(
      (await who(ac)).role,
      "admin"
    );

    /* Changed authentication factor. */

    user.firebase.sign_in_second_factor =
      "totp";

    assert.equal(
      await who(ac),
      null
    );

    delete user.firebase
      .sign_in_second_factor;

    /* Administrator session expiry. */

    now += 3600001;

    assert.equal(
      await who(ac),
      null
    );
  }
);

/* ==========================================
   WEBSITE PURCHASE VERIFICATION TEST
   ========================================== */

test(
  "Website payment code binding and consumption",

  async () => {
    m.purchaseVerification = load(
      "lib/purchaseVerification"
    );

    const {
      websiteChallenge
    } = load(
      "lib/verificationChallenge"
    );

    const job =
      "brief-" + "a".repeat(64);

    const quote = {
      owner: "jim",

      digest: "b".repeat(64),

      terms: {
        mode: "live",
        engine: "website",
        currency: "ZAR",
        price: 49900,
        version: 1
      },

      receipt: {
        mode: "live",
        price: 49900,
        version: 1,
        project: "p",
        acceptedAt: 123
      }
    };

    const make = (
      a = quote,
      s = "c"
    ) =>
      websiteChallenge(
        request(
          m.identity.sessionCookie +
            "=" +
            s.repeat(64),

          "start"
        ),

        "jim",

        "buyer@example.org",

        job,

        a
      );

    const challenge = make();

    const {
      code
    } = await challenge.issue(
      db,
      tx,
      "ip"
    );

    /* Changed purchase amount. */

    const changed =
      structuredClone(quote);

    changed.terms.price =
      changed.receipt.price =
        50000;

    assert.equal(
      await make(changed).consume(
        db,
        tx,
        code
      ),

      false
    );

    /* Different browser session. */

    assert.equal(
      await make(
        quote,
        "d"
      ).consume(
        db,
        tx,
        code
      ),

      false
    );

    /* Different agreement owner. */

    assert.throws(
      () =>
        make({
          ...quote,
          owner: "alice"
        })
    );

    /* Previously paid agreement. */

    assert.throws(
      () =>
        make({
          ...quote,
          paymentStatus: "verified"
        })
    );

    /* Successful single-use verification. */

    assert.equal(
      await challenge.consume(
        db,
        tx,
        code
      ),

      true
    );

    /* Prevent successful code replay. */

    assert.equal(
      await challenge.consume(
        db,
        tx,
        code
      ),

      false
    );
  }
);
