import "./testImports.mjs";

import test from "node:test";

import assert from "node:assert/strict";

import {registerHooks} from "node:module";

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

const {modulePlan}=await import(
  "../src/lib/advanced/databasePlan.ts"
);

const {migration}=await import(
  "../src/lib/advanced/moduleMigrations.ts"
);

const {moduleTemplates}=await import(
  "../src/lib/advanced/moduleTemplates.ts"
);

const {prepareModuleRelease}=await import(
  "../src/lib/advanced/prepareModuleRelease.ts"
);

const {digest}=await import(
  "../src/lib/knowledgePrivacy.ts"
);

hook.deregister();

const owner="customer";

const job="brief-"+"a".repeat(64);

const receipt="sample";

const project="project-"+digest([
  owner,
  job,
  "live"
]);

const reviewId=digest([
  "live",
  owner,
  project,
  job,
  receipt
]);

const input={
  owner,

  project,

  reviewId,

  sourceDigest:"b".repeat(64),

  approved:[
    "ai",
    "auth",
    "booking",
    "files",
    "payments",
    "shop",
    "voice"
  ],

  selected:[
    "reservations",
    "listings",
    "recruitment",
    "memberships",
    "learning",
    "marketplace",
    "restaurant",
    "quotations",
    "portals",
    "workflows"
  ]
};

const plan=modulePlan(input);

test(
  "All ten templates resolve to separate routes and start disabled",

  ()=>{
    const items=moduleTemplates(plan);

    assert.equal(
      new Set(
        items.map(t=>t.path)
      ).size,

      10
    );

    assert.ok(
      items.every(t=>!t.enabled)
    );

    assert.equal(
      new Set(
        plan.collections.map(c=>c.name)
      ).size,

      28
    );

    assert.throws(()=>
      modulePlan({
        ...input,
        approved:["ai","voice"]
      })
    );
  }
);

test(
  "New reviews retain removed collections and reject cross-project migrations",

  ()=>{
    const next=modulePlan({
      ...input,

      reviewId:"d".repeat(64),

      selected:["listings"]
    });

    assert.equal(
      migration(plan,next).retain.length,
      26
    );

    assert.throws(()=>
      migration(
        plan,

        modulePlan({
          ...input,
          project:"other"
        })
      )
    );

    assert.throws(()=>
      migration(
        plan,

        modulePlan({
          ...input,
          selected:["listings"]
        })
      )
    );
  }
);

function fixture(){
  const root=plan.root;

  const schemaId="c".repeat(64);

  const paymentDigest="paid";

  const output=
    "coreWebsiteProductionSources/"+reviewId;

  const base={
    owner,

    project,

    reviewId,

    job,

    receipt,

    mode:"live",

    sourceDigest:input.sourceDigest,

    databaseSchemaId:schemaId,

    fingerprint:"d".repeat(64),

    modules:plan.approved,

    root
  };

  const rows={
    ["users/"+owner]:{
      role:"customer"
    },

    ["customers/"+owner]:{},

    "settings/platform":{},

    "settings/coreEngines":{
      core:true,
      website:true
    },

    [root]:{
      owner,

      project,

      schemaId,

      status:"active",

      activeReviewId:reviewId,

      environment:"live-production"
    },

    [root+"/_system/schema-v1"]:{
      owner,

      project,

      environment:"live-production",

      modules:plan.approved,

      policy:plan.policy
    },

    [root+"/_releases/"+reviewId]:{
      ...base,

      schemaId,

      architecture:"design"
    },

    ["coreWebsiteConversionPlans/"+reviewId]:{
      ...base,

      status:"planned",

      architecture:"design",

      deploymentAuthorised:false
    },

    ["coreWebsiteLive/"+reviewId]:{
      reviewId,

      state:"live",

      validUntil:Date.now()+60000,

      url:"https://site.test/",

      binding:{
        paymentDigest,

        receipt,

        target:{
          reviewId,

          owner,

          project,

          job,

          host:"site.test"
        }
      }
    },

    ["appBuilderPurchases/"+project]:{
      reviewId,

      quoteId:job,

      ownerUid:owner,

      status:"paid",

      mode:"live",

      productType:"website",

      digest:paymentDigest,

      approvedReceipt:receipt
    },

    ["coreAgreements/"+job]:{
      owner,

      digest:paymentDigest,

      receipt:{
        project
      },

      terms:{
        mode:"live",
        engine:"website"
      },

      paymentStatus:"verified"
    },

    ["coreWebsitePayments/"+job]:{
      uid:owner,

      project,

      digest:paymentDigest,

      state:"verified",

      mode:"live"
    },

    [output]:{
      ...base,

      status:"converted_checks_passed",

      reason:"passed",

      format:"production-source-v1",

      digest:"e".repeat(64),

      checkedDigest:"e".repeat(64),

      deploymentAuthorised:false
    },

    ["coreWebsiteConversionCandidates/"+reviewId]:{
      input:base,

      status:"converted",

      outputPath:output,

      outputDigest:"e".repeat(64),

      deploymentAuthorised:false
    }
  };

  const doc=path=>({
    path,

    collection:k=>
      collection(path+"/"+k)
  });

  const collection=k=>({
    doc:(id="event")=>
      doc(k+"/"+id)
  });

  const get=ref=>({
    ref,

    exists:!!rows[ref.path],

    data:()=>rows[ref.path],

    get:k=>k.split(".").reduce(
      (v,p)=>v?.[p],
      rows[ref.path]
    )
  });

  const db={
    doc,

    collection,

    runTransaction:async f=>{
      const writes={};

      const result=await f({
        get,

        getAll:(...refs)=>refs.map(get),

        create:(r,v)=>{
          assert.ok(!rows[r.path]);

          writes[r.path]=v;
        },

        set:(r,v)=>{
          writes[r.path]=v;
        }
      });

      Object.assign(rows,writes);

      return result;
    }
  };

  return {
    db,
    rows,
    output
  };
}

test(
  "Only owner admin approves, customer prepares and retries preserve switches",

  async t=>{
    const old=
      process.env.STOCKAI_OWNER_UID;

    process.env.STOCKAI_OWNER_UID="admin";

    t.after(()=>{
      if(old===undefined)
        delete process.env.STOCKAI_OWNER_UID;

      else
        process.env.STOCKAI_OWNER_UID=old;
    });

    const {
      db,
      rows,
      output
    }=fixture();

    const user={
      uid:owner,
      role:"customer"
    };

    const admin={
      uid:"admin",
      role:"admin"
    };

    const {
      releaseDigest:d
    }=await prepareModuleRelease(
      db,
      user,
      input,
      "preview"
    );

    const run=(actor,action)=>
      prepareModuleRelease(
        db,
        actor,
        input,
        action,
        d
      );

    await assert.rejects(
      run(user,"approve")
    );

    await assert.rejects(
      run(user,"prepare")
    );

    await assert.rejects(
      prepareModuleRelease(
        db,

        admin,

        input,

        "approve",

        "0".repeat(64)
      )
    );

    await run(admin,"approve");

    await run(user,"prepare");

    const settings=
      rows[plan.root+"/_system/websiteModules-v1"];

    assert.equal(
      settings.enabled.listings,
      false
    );

    settings.enabled.listings=true;

    await run(user,"prepare");

    assert.equal(
      rows[
        plan.root+"/_system/websiteModules-v1"
      ].enabled.listings,

      true
    );

    rows[output].checkedDigest="changed";

    await assert.rejects(
      run(user,"prepare")
    );
  }
);
