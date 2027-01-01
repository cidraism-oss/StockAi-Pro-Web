import test from "node:test";

import assert from "node:assert/strict";

import ts from "typescript";

import {
  readFileSync
} from "node:fs";

import * as commands from
  "../src/lib/aiCapabilities.ts";

import * as tickets from
  "../src/lib/actionConfirmation.ts";

function load(
  path,
  imports
) {
  const code = ts.transpileModule(
    readFileSync(
      new URL(path, import.meta.url),
      "utf8"
    ),

    {
      compilerOptions: {
        module:
          ts.ModuleKind.CommonJS,

        target:
          ts.ScriptTarget.ES2022
      }
    }
  ).outputText;

  const exports = {};

  new Function(
    "exports",
    "require",
    code
  )(
    exports,

    name => {
      if (!Object.hasOwn(imports, name)) {
        throw Error(
          "Unexpected import " + name
        );
      }

      return imports[name];
    }
  );

  return exports;
}

const command = {
  owner: "owner",
  project: "project",
  id: "cart.enable"
};

function fixture() {
  class AccessDenied extends Error {}

  class Blocked extends Error {
    constructor(
      message,
      status
    ) {
      super(message);

      this.status = status;
    }
  }

  const ctx = {
    uid: "owner",

    drafts: true,

    allowed: true,

    revision: 1,

    release: "r1",

    events: [],

    state: {
      version: 1,

      selected: [
        "shop",
        "cart",
        "booking"
      ],

      enabled: [
        "shop",
        "booking"
      ]
    }
  };

  const root = {
    collection: name => ({
      doc: key => key ?? name
    })
  };

  const tx = {
    getAll: () => [
      {
        get: k =>
          k === "schemaId"
            ? "schema"
            : ctx.release
      },
      {}
    ],

    get: () => ({
      data: () => ctx.pending
    }),

    set: (ref, data) => {
      if (ref === "features-v1") {
        Object.assign(
          ctx.state,
          data
        );
      } else {
        ctx.pending = data;
      }
    },

    delete: () => {
      ctx.pending = undefined;
    },

    create: (_, data) =>
      ctx.events.push(data)
  };

  const db = {
    runTransaction: fn => fn(tx)
  };

  const access = {
    AccessDenied,

    productionAccess: async (
      _,
      tx,
      uid,
      owner,
      project,
      action,
      feature
    ) => {
      if (
        !ctx.allowed ||
        owner !== "owner" ||
        project !== "project" ||

        (
          uid !== "owner" &&
          feature !== "shop"
        )
      ) {
        throw new AccessDenied();
      }

      return {
        root,

        approved: [
          "shop",
          "booking",
          "ai"
        ]
      };
    },

    verifiedRelease: async () => ({
      get: () => "job"
    }),

    featureSettings: () =>
      ctx.state
  };

  const permissions = load(
    "../src/lib/capabilityAccess.ts",

    {
      "server-only": {},

      "./productionAccess": access,

      "./aiCapabilities": commands,

      "./assistantPermissions.mjs": {
        policy: async () => ({
          revision: ctx.revision,

          flags: {
            assistant: true,
            workspace: true,
            drafts: ctx.drafts
          }
        })
      }
    }
  );

  const route = load(
    "../src/app/api/portal/capabilities/route.ts",

    {
      "firebase-admin/firestore": {
        FieldValue: {
          serverTimestamp: () => 1
        }
      },

      "@/lib/identity": {
        identity: async () => ({
          uid: ctx.uid,
          role: "customer",
          db
        })
      },

      "@/lib/uploadShield": {
        Blocked,
        readJson: async body => body
      },

      "@/lib/productionAccess": access,

      "@/lib/aiCapabilities": commands,

      "@/lib/capabilityAccess":
        permissions,

      "@/lib/actionConfirmation":
        tickets
    }
  );

  return {
    ctx,
    post: route.POST
  };
}

test(
  "reject unsupported actions and extra parameters",
  () => {
    for (const id of [
      "refund",
      "__proto__",
      "publish",
      "cart.delete"
    ]) {
      assert.equal(
        commands.parseCapability({
          ...command,
          id
        }),

        null
      );
    }

    assert.equal(
      commands.parseCapability({
        ...command,
        confirm: true
      }),

      null
    );

    assert.equal(
      commands.parseCapability({
        ...command,
        uid: "admin"
      }),

      null
    );
  }
);

test(
  "confirmation expires after two minutes and binds the release",
  () => {
    const binding = {
      actor: "owner",

      ...command,

      release: "r1",

      schemaId: "schema",

      version: 1,

      revision: 1
    };

    const ticket = tickets.issueConfirmation(
      binding,
      100
    );

    assert.ok(
      tickets.matchesConfirmation(
        ticket,
        binding,
        ticket.token,
        120099
      )
    );

    assert.ok(
      !tickets.matchesConfirmation(
        ticket,
        binding,
        ticket.token,
        120100
      )
    );

    for (const key of Object.keys(binding)) {
      assert.ok(
        !tickets.matchesConfirmation(
          ticket,

          {
            ...binding,
            [key]: "different"
          },

          ticket.token,

          101
        )
      );
    }
  }
);

test(
  "staff can read granted status but cannot change settings",
  async () => {
    const {
      ctx,
      post
    } = fixture();

    ctx.uid = "staff";

    assert.equal(
      (
        await post({
          ...command,
          id: "cart.status"
        })
      ).status,

      200
    );

    assert.equal(
      (
        await post({
          ...command,
          id: "booking.status"
        })
      ).status,

      403
    );

    assert.equal(
      (await post(command)).status,

      403
    );

    ctx.uid = "owner";

    ctx.drafts = false;

    assert.equal(
      (await post(command)).status,

      403
    );
  }
);

test(
  "only explicit confirmation changes the cart once",
  async () => {
    const {
      ctx,
      post
    } = fixture();

    const draft = await (
      await post(command)
    ).json();

    assert.equal(
      draft.status,
      "confirmation_required"
    );

    assert.deepEqual(
      ctx.state.enabled,

      [
        "shop",
        "booking"
      ]
    );

    const apply = {
      ...command,

      confirmation:
        draft.confirmation,

      confirm: true
    };

    assert.equal(
      (
        await post({
          ...apply,
          id: "cart.disable"
        })
      ).status,

      409
    );

    assert.equal(
      (
        await (
          await post(apply)
        ).json()
      ).status,

      "applied"
    );

    assert.equal(
      (await post(apply)).status,

      409
    );

    assert.deepEqual(
      ctx.state.enabled,

      [
        "shop",
        "cart",
        "booking"
      ]
    );

    assert.equal(
      ctx.events.length,

      1
    );
  }
);

test(
  "authorization and version are rechecked before commit",
  async () => {
    const {
      ctx,
      post
    } = fixture();

    const {
      confirmation
    } = await (
      await post(command)
    ).json();

    const apply = {
      ...command,

      confirmation,

      confirm: true
    };

    ctx.allowed = false;

    assert.equal(
      (await post(apply)).status,

      403
    );

    ctx.allowed = true;

    ctx.state.version++;

    assert.equal(
      (await post(apply)).status,

      409
    );

    assert.equal(
      ctx.events.length,

      0
    );
  }
);
