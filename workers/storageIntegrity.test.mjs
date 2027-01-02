import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {Readable} from "node:stream";
import ts from "typescript";

import {processNext} from "./storageMigration.mjs";

const require=createRequire(import.meta.url);

function setup(){
  const env={
    STOCKAI_OWNER_UID:"owner",
    FIREBASE_STORAGE_BUCKET:"demo.test",
    WEBSITE_S3_URL:"https://example.org",
    WEBSITE_S3_BUCKET:"archive",
    WEBSITE_S3_REGION:"test-1",
    WEBSITE_S3_ACCESS_KEY:"demo",
    WEBSITE_S3_SECRET_KEY:"dummy",

    WEBSITE_ARCHIVE_KEYS:JSON.stringify({
      primary:"ab".repeat(32)
    }),

    WEBSITE_ARCHIVE_KEY_ID:"primary"
  };

  const objects=new Map();
  const rows=new Map();

  const cfg={
    website:true
  };

  rows.set("settings/coreEngines",cfg);

  rows.set("coreBuildJobs/job",{
    engine:"website",
    status:"completed",

    scope:{
      quoteId:"job",
      delivery:"demo",
      owner:"customer",
      project:"shop",
      mode:"test"
    },

    workflow:{
      receipts:{
        packageDemo:"package-v1-"+"a".repeat(64)
      }
    }
  });

  const snap=ref=>({
    ref,
    exists:rows.has(ref.path),
    data:()=>rows.get(ref.path),
    updateTime:1,

    get:k=>k.split(".").reduce(
      (v,p)=>v?.[p],
      rows.get(ref.path)
    )
  });

  const doc=path=>({
    path,

    get:()=>snap(doc(path)),

    update:v=>Object.assign(
      rows.get(path),
      v
    ),

    collection:k=>collection(path+"/"+k)
  });

  const collection=k=>({
    doc:(id="event")=>doc(k+"/"+id)
  });

  const tx={
    get:snap,

    getAll:(...refs)=>refs.map(snap),

    create:(r,v)=>{
      assert.ok(!rows.has(r.path));
      rows.set(r.path,v);
    },

    update:(r,v)=>Object.assign(
      rows.get(r.path),
      v
    ),

    set:(r,v,o)=>rows.set(
      r.path,
      o?.merge
        ?{...rows.get(r.path),...v}
        :v
    )
  };

  const db={
    doc,
    collection,
    runTransaction:f=>f(tx)
  };

  const user={
    db,
    uid:"owner",
    role:"admin"
  };

  const bucket={
    getMetadata:async()=>[{}],

    file:path=>({
      save:async(bytes,opt)=>{
        assert.equal(
          opt.preconditionOpts.ifGenerationMatch,
          0
        );

        if(objects.has(path))
          throw {code:412};

        objects.set(
          path,
          Buffer.from(bytes)
        );
      },

      createReadStream:()=>Readable.from([
        objects.get(path)
      ])
    })
  };

  const mocks={
    "server-only":{},

    identity:{
      identity:async()=>user
    },

    app:{
      getApp:()=>({})
    },

    storage:{
      getStorage:()=>({
        bucket:()=>bucket
      })
    },

    packageWorker:{
      readDemoPackage:async()=>new Map([
        ["page.tsx","private sample"]
      ])
    }
  };

  const send=async(url,opt)=>{
    assert.equal(opt.redirect,"error");

    assert.match(
      opt.headers.Authorization,
      /^AWS4-HMAC-SHA256 /
    );

    if(opt.method==="PUT"){
      assert.equal(
        opt.headers["if-none-match"],
        "*"
      );

      if(objects.has(url.pathname))
        return new Response(null,{status:412});

      objects.set(
        url.pathname,
        Buffer.from(opt.body)
      );

      return new Response(null);
    }

    return new Response(
      objects.get(url.pathname)
    );
  };

  function load(path){
    const js=ts.transpileModule(
      readFileSync("src/"+path+".ts","utf8"),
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
      k=>mocks[k.split("/").pop()]??require(k),
      {env},
      send
    );

    return out;
  }

  for(const k of [
    "uploadShield",
    "knowledgePrivacy",
    "infrastructure",
    "infrastructureSecrets",
    "storageUsage",
    "firebaseStorage",
    "s3Storage",
    "storageRouter",
    "storageMigration",
    "storageControl"
  ]){
    mocks[k]=load("lib/"+k);
  }

  const api=load("app/api/admin/storage/route");

  const post=body=>api.POST(
    new Request("https://example.org",{
      method:"POST",

      headers:{
        "Content-Type":"application/json"
      },

      body:JSON.stringify({
        confirmed:true,
        ...body
      })
    })
  );

  rows.set("websiteInfrastructureChecks/storage",{
    passed:true,
    key:mocks.infrastructureSecrets.binding("storage")
  });

  return {
    post,
    db,
    env,
    cfg,
    objects,
    user,
    ...mocks.storageMigration,
    ...mocks.storageControl
  };
}

test(
  "Owner switch rejects stale changes and preserves existing engine settings",
  async()=>{
    const {post,user,db}=setup();

    const body={
      action:"firebase",
      version:0,
      enabled:true
    };

    user.uid="other";

    assert.equal(
      (await post(body)).status,
      403
    );

    user.uid="owner";

    assert.equal(
      (await post({
        ...body,
        confirmed:false
      })).status,
      400
    );

    assert.equal(
      (await post(body)).status,
      200
    );

    assert.equal(
      (await post(body)).status,
      409
    );

    assert.equal(
      (await db.doc("settings/coreEngines").get())
        .get("website"),
      true
    );
  }
);

for(const provider of ["firebase","s3"]){
  test(
    provider+" encrypted copies and damage detection",
    async()=>{
      const {
        db,
        post,
        cfg,
        objects,
        migratePackage,
        providerView
      }=setup();

      const queue={
        action:"queue",
        job:"job",
        provider
      };

      assert.equal(
        (await post(queue)).status,
        503
      );

      Object.assign(cfg,{
        websiteFirebaseArchives:true,
        websiteOffsiteStorage:true
      });

      const {id}=await (
        await post(queue)
      ).json();

      assert.equal(
        await migratePackage(db,id),
        "verified"
      );

      assert.equal(
        (await (await post(queue)).json()).id,
        id
      );

      assert.equal(
        await migratePackage(db,id),
        "skip"
      );

      assert.equal(
        (await providerView(db,provider,true))
          .usage.count,
        1
      );

      const raw=[...objects.values()][0];

      assert.ok(
        !raw.includes("private sample")
      );

      assert.equal(
        (await post({
          action:"verify",
          id
        })).status,
        200
      );

      raw[raw.length-1]^=1;

      assert.equal(
        (await post({
          action:"verify",
          id
        })).status,
        503
      );
    }
  );
}

test(
  "Changed bucket fails safely and permits owner retry",
  async()=>{
    const {
      cfg,
      post,
      env,
      db,
      migratePackage,
      objects
    }=setup();

    cfg.websiteFirebaseArchives=true;

    const {id}=await (
      await post({
        action:"queue",
        provider:"firebase",
        job:"job"
      })
    ).json();

    env.FIREBASE_STORAGE_BUCKET="changed.test";

    assert.equal(
      await migratePackage(db,id),
      "failed"
    );

    assert.equal(objects.size,0);

    env.FIREBASE_STORAGE_BUCKET="demo.test";

    assert.equal(
      (await post({
        action:"retry",
        id
      })).status,
      200
    );

    assert.equal(
      await migratePackage(db,id),
      "verified"
    );
  }
);

test(
  "Disabled worker avoids migration queries",
  async t=>{
    const old=process.env.STOCKAI_OWNER_UID;

    process.env.STOCKAI_OWNER_UID="owner";

    t.after(()=>{
      if(old===undefined)
        delete process.env.STOCKAI_OWNER_UID;
      else
        process.env.STOCKAI_OWNER_UID=old;
    });

    const {db}=setup();

    assert.equal(
      await processNext(
        db,
        new AbortController().signal
      ),
      "disabled"
    );
  }
);
