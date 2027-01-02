import test from "node:test";

import assert from "node:assert/strict";

import {
  readFileSync
} from "node:fs";

import {
  createRequire
} from "node:module";

import ts from "typescript";

import {
  cycle,
  eligible,
  retryDelay
} from "./integrationDelivery.mjs";

const require=createRequire(
  import.meta.url
);

const config={
  owner:"user",

  project:"site",

  service:"email",

  url:"https://example.org/events",

  inbound:"a".repeat(64),

  outbound:"b".repeat(64)
};

const review="c".repeat(64);

function setup(){
  const env={
    WEBSITE_INTEGRATIONS:
      JSON.stringify([config])
  };

  const rows={
    "settings/coreEngines":{
      core:true,

      website:true
    },

    "settings/platform":{},

    root:{
      activeReviewId:review
    }
  };

  const doc=path=>({
    path,

    exists:!!rows[path],

    get:k=>rows[path]?.[k],

    data:()=>rows[path]
  });

  const tx={
    get:r=>doc(r.path),

    getAll:(...rs)=>
      rs.map(r=>doc(r.path)),

    create:(r,v)=>{
      assert.ok(
        !rows[r.path]
      );

      rows[r.path]=v;
    },

    update:(r,v)=>
      Object.assign(
        rows[r.path],
        v
      )
  };

  const db={
    doc,

    collection:k=>({
      doc:id=>doc(k+"/"+id)
    }),

    runTransaction:f=>f(tx)
  };

  const mocks={
    "server-only":{},

    productionAccess:{
      AccessDenied:class extends Error{},

      verifiedRelease:()=>true,

      productionAccess:()=>({
        root:doc("root"),

        approved:["email"]
      })
    }
  };

  const calls=[];

  let code=503;

  for(const name of [
    "projectFinance",
    "knowledgePrivacy",
    "integrationRegistry",
    "integrationEvents",
    "integrationDelivery"
  ]){
    const js=ts.transpileModule(
      readFileSync(
        "src/lib/"+name+".ts",

        "utf8"
      ),

      {
        compilerOptions:{
          target:ts.ScriptTarget.ES2022,

          module:ts.ModuleKind.CommonJS
        }
      }
    ).outputText;

    const out={};

    new Function(
      "exports",

      "require",

      "process",

      "fetch",

      js
    )(
      out,

      k=>
        mocks[k.split("/").pop()]??
        require(k),

      {env},

      async(url,options)=>{
        calls.push({
          url,

          options
        });

        return new Response(
          null,

          {
            status:code
          }
        );
      }
    );

    mocks[name]=out;
  }

  const reg=mocks.integrationRegistry;

  const api=mocks.integrationEvents;

  const c=reg.registry()[0];

  const access=rows[
    reg.connections+"/"+c.id
  ]={
    ...c,

    admin:true,

    customer:true,

    version:2,

    reviewId:review
  };

  const push=()=>api.enqueue(
    db,

    tx,

    {
      owner:c.owner,

      project:c.project,

      connection:c.id,

      reviewId:review,

      topic:c.topic,

      reference:"d".repeat(64)
    }
  );

  return {
    api,

    c,

    push,

    access,

    calls,

    respond:n=>{
      code=n;
    },

    row:id=>
      rows[reg.events+"/"+id],

    send:id=>
      mocks.integrationDelivery.deliver(
        db,

        id
      )
  };
}

test(
  "Both switches are required and a changed version blocks queued delivery",

  async()=>{
    const f=setup();

    f.access.customer=false;

    await assert.rejects(
      f.push()
    );

    f.access.customer=true;

    const id=await f.push();

    assert.equal(
      await f.push(),
      id
    );

    f.access.version++;

    assert.equal(
      await f.send(id),
      "skip"
    );

    assert.equal(
      f.row(id).status,
      "blocked"
    );

    assert.equal(
      f.calls.length,
      0
    );
  }
);

test(
  "Transient failure backs off and retains delivery identity",

  async()=>{
    const f=setup();

    const id=await f.push();

    assert.equal(
      await f.send(id),
      "queued"
    );

    assert.equal(
      await f.send(id),
      "skip"
    );

    f.row(id).due=0;

    f.respond(202);

    assert.equal(
      await f.send(id),
      "accepted"
    );

    for(const {
      url,
      options:o
    } of f.calls){
      assert.equal(
        url,
        config.url
      );

      assert.equal(
        o.redirect,
        "error"
      );

      assert.equal(
        o.headers["Idempotency-Key"],
        id
      );

      assert.equal(
        o.headers["X-StockAI-Signature"],

        f.api.signature(
          config.outbound,

          f.c.id,

          o.headers["X-StockAI-Time"],

          o.body
        )
      );
    }

    assert.equal(
      retryDelay(5),
      480000
    );
  }
);

test(
  "Expired lease recovers and sixth failure ends retries",

  async()=>{
    const f=setup();

    const id=await f.push();

    Object.assign(
      f.row(id),

      {
        status:"running",

        due:0,

        attempts:5,

        lease:"expired"
      }
    );

    assert.equal(
      await f.send(id),
      "failed"
    );

    assert.equal(
      await f.send(id),
      "skip"
    );

    assert.equal(
      f.calls.length,
      1
    );
  }
);

test(
  "Receipts reject stale timestamps, changed contents and wrong keys",

  ()=>{
    const {
      api,
      c
    }=setup();

    const time=String(
      Date.now()
    );

    const body=Buffer.from(
      JSON.stringify({
        event:review,

        status:"delivered"
      })
    );

    const mac=api.signature(
      c.inbound,

      c.id,

      time,

      body
    );

    assert.equal(
      api.checkReceipt(
        c.inbound,

        c.id,

        time,

        mac,

        body
      ).status,

      "delivered"
    );

    assert.throws(()=>
      api.checkReceipt(
        c.inbound,

        c.id,

        time,

        mac,

        body,

        Number(time)+301000
      )
    );

    assert.throws(()=>
      api.checkReceipt(
        c.outbound,

        c.id,

        time,

        mac,

        body
      )
    );

    assert.throws(()=>
      api.checkReceipt(
        c.inbound,

        c.id,

        time,

        mac,

        Buffer.from("{}")
      )
    );
  }
);

test(
  "CRM requires consent and unverified payments are excluded",

  ()=>{
    const crm={
      ...config,

      service:"crm"
    };

    assert.equal(
      eligible(
        crm,

        {
          reviewId:review
        },

        review
      ),

      false
    );

    assert.equal(
      eligible(
        crm,

        {
          reviewId:review,

          crmConsent:true
        },

        review
      ),

      true
    );

    assert.equal(
      eligible(
        {
          ...config,

          service:"payments"
        },

        {
          ...config,

          mode:"test",

          verified:true
        },

        review
      ),

      false
    );
  }
);

test(
  "An empty registry performs no database queries",

  async t=>{
    const old=
      process.env.WEBSITE_INTEGRATIONS;

    t.after(()=>{
      if(old===undefined){
        delete process.env.WEBSITE_INTEGRATIONS;

      }else{
        process.env.WEBSITE_INTEGRATIONS=old;
      }
    });

    process.env.WEBSITE_INTEGRATIONS="[]";

    assert.equal(
      (
        await cycle({})
      ).errors,

      0
    );
  }
);
