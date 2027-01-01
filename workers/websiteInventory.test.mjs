import "./testImports.mjs";

import test from "node:test";

import assert from "node:assert/strict";

const {
  cart,
  limits,
  quantity
} = await import(
  "../src/lib/productQuantity.ts"
);

const {
  movement,
  availability,
  lowStock
} = await import(
  "../src/lib/productInventory.ts"
);

const {
  queue,
  reservation,
  expireOne
} = await import(
  "../src/lib/stockReservation.ts"
);

const rules = {
  minimum: 5,
  increment: 3,
  maximum: 15
};

const stock = {
  onHand: 10,
  reserved: 0,
  lowAt: 2,
  backorders: false,
  showCount: false
};

const lines = [
  {
    id: "bin",
    quantity: 8
  }
];

test(
  "minimum, increment and maximum",
  () => {
    assert.equal(quantity(1), 1);

    assert.equal(
      quantity(9999),
      9999
    );

    for (
      const n of [5, 8, 11, 14]
    ) {
      assert.equal(
        quantity(n, rules),
        n
      );
    }

    for (
      const n of [
        0,
        4,
        6,
        15,
        17,
        5.5,
        "5",
        NaN
      ]
    ) {
      assert.throws(
        () => quantity(n, rules)
      );
    }

    for (
      const x of [
        { increment: 0 },
        {
          minimum: 5,
          maximum: 4
        },
        { min: 1 },
        null
      ]
    ) {
      assert.throws(
        () => limits(x)
      );
    }

    assert.throws(
      () =>
        cart([
          ...lines,
          ...lines
        ])
    );

    assert.throws(
      () =>
        cart([
          {
            id: "bad/path",
            quantity: 1
          }
        ])
    );
  }
);

test(
  "stock visibility, low stock and backorders",
  () => {
    assert.equal(
      availability(undefined).maxOrder,
      9999
    );

    assert.equal(
      availability(stock, rules).maxOrder,
      8
    );

    assert.equal(
      "available" in availability(stock),
      false
    );

    const held = movement(
      stock,
      8,
      "hold"
    );

    assert.ok(lowStock(held));

    assert.equal(
      availability({
        ...held,
        showCount: true
      }).available,
      2
    );

    assert.throws(
      () =>
        movement(
          held,
          3,
          "hold"
        )
    );

    const more = movement(
      {
        ...held,
        backorders: true
      },
      5,
      "hold"
    );

    assert.equal(
      movement(
        more,
        13,
        "sell"
      ).onHand,
      -3
    );

    assert.equal(stock.reserved, 0);
  }
);

function fixture() {
  const root =
    "tenants/owner/projects/project-" +
    "b".repeat(64) +
    "/environments/live-production";

  const order =
    root +
    "/orders/" +
    "a".repeat(64);

  const rows = new Map();

  const doc = path => ({
    path,

    id: path.split("/").at(-1),

    parent: {
      parent: {
        collection: name =>
          collection(
            path
              .split("/")
              .slice(0, -2)
              .join("/") +
              "/" +
              name
          )
      }
    }
  });

  const collection = name => ({
    doc: id =>
      doc(name + "/" + id)
  });

  const get = ref => {
    const data = rows.get(ref.path);

    return {
      ref,

      exists: !!data,

      data: () => data,

      get: k => data?.[k]
    };
  };

  const tx = {
    get,

    getAll: (...refs) =>
      refs.map(get),

    create(ref, data) {
      assert.ok(!rows.has(ref.path));

      rows.set(ref.path, data);
    },

    update(ref, data) {
      assert.ok(rows.has(ref.path));

      rows.set(ref.path, {
        ...rows.get(ref.path),
        ...data
      });
    }
  };

  const db = {
    doc,

    collection,

    runTransaction: fn =>
      fn(tx)
  };

  const product =
    root + "/catalogue/bin";

  rows.set(product, {
    limits: rules,
    stock
  });

  return {
    run: (action, time, items) =>
      reservation(
        db,
        tx,
        doc(order),
        action,
        items,
        time,
        100
      ),

    current: () =>
      rows.get(product).stock,

    expire: () =>
      expireOne(
        db,
        doc(
          [...rows.keys()].find(
            k =>
              k.startsWith(queue + "/")
          )
        )
      )
  };
}

test(
  "duplicate holds and payments deduct once",
  async () => {
    const f = fixture();

    await assert.rejects(
      f.run(
        "hold",
        1,
        [
          {
            id: "bin",
            quantity: 6
          }
        ]
      )
    );

    await assert.rejects(
      f.run(
        "hold",
        1,
        [
          {
            id: "bin",
            quantity: 11
          }
        ]
      )
    );

    assert.equal(
      await f.run(
        "hold",
        1,
        lines
      ),
      "held"
    );

    assert.equal(
      await f.run(
        "hold",
        2,
        lines
      ),
      "held"
    );

    assert.equal(
      f.current().reserved,
      8
    );

    await assert.rejects(
      f.run(
        "hold",
        2,
        [
          {
            id: "bin",
            quantity: 5
          }
        ]
      )
    );

    assert.equal(
      await f.run("sell", 3),
      "sold"
    );

    assert.equal(
      await f.run("sell", 4),
      "sold"
    );

    assert.equal(
      await f.run("release", 5),
      "sold"
    );

    assert.deepEqual(
      f.current(),
      {
        ...stock,
        onHand: 2
      }
    );
  }
);

test(
  "expiry and cancellation release once",
  async () => {
    for (
      const action of [
        "expire",
        "release"
      ]
    ) {
      const f = fixture();

      await f.run(
        "hold",
        1,
        lines
      );

      assert.equal(
        await f.run("expire", 100),
        "held"
      );

      if (action === "expire") {
        assert.equal(
          await f.expire(),
          "expired"
        );
      } else {
        assert.equal(
          await f.run("release", 50),
          "released"
        );
      }

      assert.equal(
        await f.expire(),
        "skipped"
      );

      assert.equal(
        await f.run("sell", 120),
        "review"
      );

      assert.deepEqual(
        f.current(),
        stock
      );
    }
  }
);

test(
  "payment at deadline requires review before expiry job runs",
  async () => {
    const f = fixture();

    await f.run(
      "hold",
      1,
      lines
    );

    assert.equal(
      await f.run("sell", 101),
      "review"
    );

    assert.equal(
      await f.run("sell", 102),
      "review"
    );

    assert.deepEqual(
      f.current(),
      stock
    );
  }
);
