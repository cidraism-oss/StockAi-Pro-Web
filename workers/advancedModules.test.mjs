import "./testImports.mjs";

import test from "node:test";

import assert from "node:assert/strict";

import {
  registerHooks
} from "node:module";

const hook=registerHooks({
  resolve(name,ctx,next){
    return name==="server-only"

      ?{
        shortCircuit:true,

        url:"data:text/javascript,export%20%7B%7D"
      }

      :next(name,ctx);
  }
});

const {
  forms,
  minor,
  formData
}=await import(
  "../src/lib/advanced/moduleForms.ts"
);

const {
  permits
}=await import(
  "../src/lib/advanced/modulePermissions.ts"
);

const {
  captureTerms
}=await import(
  "../src/lib/advanced/marketplaceSettlement.ts"
);

const {
  allocate
}=await import(
  "../src/lib/modules/marketplace.ts"
);

const {
  menu
}=await import(
  "../src/lib/modules/restaurant.ts"
);

const {
  course
}=await import(
  "../src/lib/modules/learning.ts"
);

const {
  workflow
}=await import(
  "../src/lib/modules/workflows.ts"
);

const {
  websiteModules
}=await import(
  "../src/lib/websiteModules.ts"
);

hook.deregister();

const key="a".repeat(64);

function form(
  id,
  values
){
  const data=new FormData();

  for(
    const [k,v]
    of Object.entries(values)
  ){
    data.set(k,v);
  }

  return formData(
    id,
    data,
    key
  );
}

test(
  "Dashboard records match all ten registered modules",

  ()=>{
    const modules=websiteModules(
      Object.keys(forms),

      [
        "ai",
        "auth",
        "booking",
        "files",
        "payments",
        "shop",
        "voice"
      ]
    );

    assert.equal(
      modules.length,
      10
    );

    for(const m of modules){
      assert.ok(
        m.records.includes(
          forms[m.id].record
        )
      );
    }
  }
);

test(
  "Prices preserve cents and reject excess precision",

  ()=>{
    assert.equal(
      minor("19.90"),
      1990
    );

    assert.equal(
      minor("0.01"),
      1
    );

    for(const s of [
      "-1",
      "0.001",
      "1e6",
      "",
      "9999999999999999"
    ]){
      assert.throws(()=>
        minor(s)
      );
    }
  }
);

test(
  "Forms produce valid menus, lessons and workflow stages",

  ()=>{
    const dishes=form(
      "restaurant",

      {
        dishes:"Tea | 15.50",

        currency:"ZAR"
      }
    );

    assert.equal(
      [
        ...menu(dishes.items).values()
      ][0].unitMinor,

      1550
    );

    const c=form(
      "learning",

      {
        title:"Safety",

        lessons:"Start | First\nFinish | Last"
      }
    );

    assert.equal(
      course(
        c.title,
        c.lessons
      ).lessons.length,

      2
    );

    const w=form(
      "workflows",

      {
        name:"Check",

        stages:"Review | manager"
      }
    );

    assert.equal(
      workflow(
        w.name,
        w.steps
      ).steps[0].role,

      "manager"
    );

    assert.throws(()=>
      form(
        "restaurant",

        {
          dishes:"Tea"
        }
      )
    );
  }
);

test(
  "Module grants require exact operation and collection",

  ()=>{
    const g={
      module:"listings",

      record:"listings",

      action:"read"
    };

    const rights=[
      "listings:listings:read"
    ];

    assert.ok(
      permits(
        rights,
        g
      )
    );

    assert.ok(
      !permits(
        rights,

        {
          ...g,

          action:"update"
        }
      )
    );

    assert.ok(
      !permits(
        rights,

        {
          ...g,

          record:"enquiries"
        }
      )
    );

    assert.ok(
      !permits(
        ["*"],
        g
      )
    );
  }
);

test(
  "Checkout captures vendor fees and rejects duplicate products",

  ()=>{
    const t={
      vendor:{
        id:key,

        name:"Shop",

        active:true
      },

      offer:{
        vendorId:key,

        productId:"p",

        unitMinor:110,

        currency:"ZAR",

        feeBps:500,

        rules:{},

        active:true
      }
    };

    let saved;

    const tx={
      create:(ref,data)=>{
        saved=data;
      }
    };

    const order={
      id:key,

      collection:()=>({
        doc:()=>({})
      })
    };

    assert.throws(()=>
      captureTerms(
        tx,
        order,
        key,
        [t,t]
      )
    );

    captureTerms(
      tx,
      order,
      key,
      [t]
    );

    t.offer.feeBps=900;

    const calculate=(
      paymentStatus,
      totalMinor
    )=>allocate(
      {
        id:key,

        deliveryMinor:20,

        totalMinor,

        cancelled:false,

        currency:"ZAR",

        paymentStatus
      },

      [
        {
          orderId:key,

          productId:"p",

          quantity:1,

          unitMinor:110
        }
      ],

      new Map([
        [
          "p",
          saved.rows[0]
        ]
      ])
    );

    assert.equal(
      calculate(
        "paid",
        130
      )[0].netMinor,

      104
    );

    assert.throws(()=>
      calculate(
        "paid_stock_review",
        130
      )
    );

    assert.throws(()=>
      calculate(
        "paid",
        129
      )
    );
  }
);
