import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import * as crypto from "node:crypto";
import ts from "typescript";

function fixture() {
  const release = "a".repeat(64);

  const project =
    "project-" + "b".repeat(64);

  const path =
    "tenants/owner/projects/" +
    project +
    "/environments/live-production";

  const rows = new Map([
    [
      path,
      {
        activeReviewId: release
      }
    ]
  ]);

  const collection = p => ({
    doc: (
      id = crypto.randomUUID()
    ) => doc(p + "/" + id),

    where: (key, op, value) => ({
      limit: n => ({
        prefix: p + "/",
        key,
        value,
        n
      })
    })
  });

  const doc = path => ({
    path,

    id: path.split("/").at(-1),

    get: () => tx.get(doc(path)),

    collection: k =>
      collection(path + "/" + k),

    parent: {
      parent: {
        collection: k =>
          collection(
            path
              .split("/")
              .slice(0, -2)
              .join("/") +
            "/" +
            k
          )
      }
    }
  });

  const tx = {
    get(r) {
      if (r.prefix) {
        const docs = [...rows.keys()]
          .filter(
            k =>
              k.startsWith(r.prefix) &&
              rows.get(k)[r.key] === r.value
          )
          .slice(0, r.n)
          .map(k => tx.get(doc(k)));

        return {
          docs,
          size: docs.length
        };
      }

      return {
        id: r.id,

        ref: r,

        exists: rows.has(r.path),

        data: () => rows.get(r.path),

        get: k => rows.get(r.path)?.[k]
      };
    },

    getAll: (...refs) =>
      refs.map(r => tx.get(r)),

    set: (r, v, o) =>
      rows.set(
        r.path,

        o?.merge
          ? {
              ...rows.get(r.path),
              ...v
            }
          : v
      ),

    create(r, v) {
      assert.ok(!rows.has(r.path));

      rows.set(r.path, v);
    },

    update: (r, v) =>
      Object.assign(
        rows.get(r.path),
        v
      )
  };

  const db = {
    collection,

    doc,

    runTransaction:
      fn => fn(tx)
  };

  const key = "sk_live_fixture";

  let response;

  const deps = {
    "server-only": {},

    "node:crypto": crypto,

    firestore: {
      FieldValue: {
        serverTimestamp: () => 1,
        delete: () => null
      }
    },

    identity: {
      identity: async () => ({
        uid: "owner",
        role: "customer",
        db
      })
    },

    store: {
      database: () => db
    },

    projectFinance: {
      safeId: v =>
        typeof v === "string" && !!v
    },

    productionAccess: {
      productionAccess: async () => ({
        root: doc(path)
      }),

      AccessDenied: class extends Error {}
    },

    databaseSchema: {
      schema: {
        catalogue: {
          fields: {
            sku: 1,
            name: 1,
            currency: 1,
            priceMinor: 1
          }
        }
      }
    },

    merchantProvider: {
      merchant: async () => key
    }
  };

  function load(file) {
    const src = readFileSync(
      new URL(
        "../src/" + file + ".ts",
        import.meta.url
      ),

      "utf8"
    );

    const js = ts.transpileModule(
      src,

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
      "fetch",
      js
    )(
      out,

      k => deps[k.split("/").at(-1)],

      async () =>
        Response.json({
          status: true,
          data: response
        })
    );

    return out;
  }

  for (
    const k of [
      "uploadShield",
      "productQuantity",
      "productInventory",
      "stockReservation",
      "fulfilment",
      "businessRecords",
      "paymentStock",
      "merchantReconciliation"
    ]
  ) {
    deps[k] = load("lib/" + k);
  }

  deps.uploadShield.readJson =
    async r => r;

  const create = load(
    "app/api/portal/products/create/route"
  ).POST;

  const order = load(
    "app/api/portal/orders/history/route"
  ).POST;

  const call = async (
    fn,
    body,
    status = 200
  ) => {
    const res = await fn({
      project,
      release,
      ...body
    });

    const data = await res.json();

    assert.equal(
      res.status,
      status,
      JSON.stringify(data)
    );

    return data;
  };

  const values = {
    sku: "BIN",
    name: "Bin",
    currency: "ZAR",
    priceMinor: 5000
  };

  const settings = {
    action: "prepare",

    values,

    limits: {
      minimum: 5,
      maximum: 20,
      increment: 5
    },

    stock: {
      onHand: 10,
      lowAt: 5,
      backorders: false,
      showCount: false
    }
  };

  async function product() {
    const {ticket} = await call(
      create,
      settings
    );

    const body = {
      action: "confirm",
      ticket,
      confirm: true
    };

    const saved = await call(
      create,
      body
    );

    assert.deepEqual(
      await call(create, body),
      saved
    );

    return saved;
  }

  async function scenario(mode) {
    const p = await product();

    const item = {
      ...values,
      id: p.id,
      quantity: 5
    };

    const id = "d".repeat(64);

    const ref = doc(
      path + "/orders/" + id
    );

    const reference =
      "shop-" + "c".repeat(32);

    const email = "buyer@example.org";

    const fp =
      deps.uploadShield.fingerprint;

    const code = fp(
      JSON.stringify([
        "owner",
        project
      ])
    );

    rows.set(ref.path, {
      totalMinor: 25000,
      currency: "ZAR"
    });

    let detail = {
      email,

      status: "confirmed",

      paymentStatus: "pending",

      paymentReference: reference,

      receiptLines: [item],

      stockReserved: true,

      fulfilment: {
        method: "Delivery"
      }
    };

    rows.set(
      ref.path + "/_private/checkout",
      detail
    );

    rows.set(
      "shopPaymentReferences/" + reference,

      {
        id,
        project,
        owner: "owner",
        code,
        mode: "live",
        email,

        keyId: fp(key),

        total: 25000,

        currency: "ZAR"
      }
    );

    response = {
      reference,

      domain: "live",

      status: "success",

      amount: 25000,

      currency: "ZAR",

      customer: {
        email
      }
    };

    await deps.stockReservation.reservation(
      db,
      tx,
      ref,
      "hold",
      [item]
    );

    const update = {
      action: "update",
      id,
      expected: "confirmed"
    };

    await call(
      order,

      {
        ...update,
        next: "fulfilled"
      },

      409
    );

    if (mode === "cancel") {
      await call(
        order,

        {
          ...update,
          next: "cancelled"
        }
      );
    }

    if (mode === "late") {
      rows.get(
        "coreStockReservations/" +
        fp(ref.path)
      ).expires = 1;
    }

    for (let i = 0; i < 2; i++) {
      await deps.merchantReconciliation.verify(
        code,
        key,
        reference
      );
    }

    const paid = mode === "paid";

    detail = rows.get(
      ref.path + "/_private/checkout"
    );

    assert.equal(
      detail.paymentStatus,

      paid
        ? "paid"
        : mode === "late"
          ? "paid_stock_review"
          : "paid_after_cancellation"
    );

    assert.equal(
      detail.paymentReview,
      !paid
    );

    assert.equal(
      [...rows.keys()].filter(
        k => k.startsWith("shopMail/")
      ).length,

      paid ? 3 : 0
    );

    await call(
      order,

      {
        ...update,

        expected: detail.status,

        next: "fulfilled"
      },

      paid ? 200 : 409
    );

    const s = rows.get(
      path + "/catalogue/" + p.id
    ).stock;

    assert.equal(s.reserved, 0);

    assert.equal(
      s.onHand,

      paid ? 5 : 10
    );
  }

  return {
    call,
    create,
    product,
    settings,
    scenario
  };
}

test(
  "private product includes inventory, rejects duplicate SKU and forged reserved units",
  async () => {
    const {
      call,
      create,
      product,
      settings
    } = fixture();

    await call(
      create,

      {
        ...settings,

        stock: {
          ...settings.stock,
          reserved: 1
        }
      },

      400
    );

    const p = await product();

    assert.equal(
      p.inventory.stock.reserved,
      0
    );

    assert.equal(
      p.inventory.limits.minimum,
      5
    );

    await call(
      create,
      settings,
      409
    );
  }
);

for (
  const mode of [
    "paid",
    "late",
    "cancel"
  ]
) {
  test(
    "stock, dispatch and duplicate notification handling · " +
    mode,

    () => fixture().scenario(mode)
  );
}
