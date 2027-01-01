import test from "node:test";

import assert from "node:assert/strict";

import fs from "node:fs";

import ts from "typescript";

/* ==========================================
   STOCKAI-PRO DASHBOARD ACCESS TESTS
   ========================================== */

test(
  "Dashboard expiry and sign-out",

  async () => {
    /* ======================================
       LOAD ACTUAL SESSION MONITOR
       ====================================== */

    const src = fs.readFileSync(
      "src/lib/portalSession.ts",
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

    /* ======================================
       SIMULATED BROWSER STATE
       ====================================== */

    const out = {};

    const calls = [];

    const redirects = [];

    let tick;

    let leave;

    let count = 0;

    let status = 503;

    /* ======================================
       SIMULATED FIREBASE AUTHENTICATION
       ====================================== */

    const firebase = {
      beforeAuthStateChanged: (
        _,
        fn
      ) => {
        leave = fn;

        count++;
      },

      onAuthStateChanged: () => {}
    };

    /* ======================================
       SIMULATED WINDOW
       ====================================== */

    const win = {
      addEventListener() {},

      setInterval(fn) {
        tick = fn;
      }
    };

    const loc = {
      pathname:
        "/customer-portal/setup",

      replace: p =>
        redirects.push(p)
    };

    /* ======================================
       SIMULATED VERIFICATION ENDPOINT
       ====================================== */

    const send = async (
      _,
      options
    ) => {
      calls.push(
        JSON.parse(
          options.body
        ).action
      );

      return Response.json(
        {
          verified: false
        },

        {
          status
        }
      );
    };

    /* ======================================
       INITIALISE MONITOR TEST ENVIRONMENT
       ====================================== */

    new Function(
      "exports",
      "require",
      "window",
      "document",
      "location",
      "fetch",
      js
    )(
      out,

      () => firebase,

      win,

      win,

      loc,

      send
    );

    const auth = {
      currentUser: {
        getIdToken: async () =>
          "token"
      }
    };

    /* ======================================
       PREVENT DUPLICATE MONITORS
       ====================================== */

    out.watchPortal(auth);

    out.watchPortal(auth);

    assert.equal(
      count,
      1
    );

    /* ======================================
       PROTECT CUSTOMER ACCOUNT SETUP
       ====================================== */

    await tick();

    assert.deepEqual(
      calls,
      []
    );

    /* ======================================
       TEMPORARY SERVICE FAILURE
       ====================================== */

    loc.pathname =
      "/admin-portal";

    await tick();

    assert.deepEqual(
      redirects,
      []
    );

    /* ======================================
       CONFIRMED SESSION EXPIRY
       ====================================== */

    status = 200;

    await tick();

    assert.deepEqual(
      redirects,
      [
        "/signin"
      ]
    );

    /* ======================================
       VERIFY SERVER LOGOUT REQUEST
       ====================================== */

    await leave(null);

    assert.deepEqual(
      calls,
      [
        "status",
        "status",
        "logout"
      ]
    );
  }
);
