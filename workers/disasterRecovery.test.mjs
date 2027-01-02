import test from "node:test";

import assert from "node:assert/strict";

import {createHash} from "node:crypto";

import {
  backup,
  hash,
  open,
  seal,
  snapshot
} from "./backup.mjs";

import {restore} from "./restore.mjs";

import {replicate} from "./replicate.mjs";

import {monitor} from "./securityMonitor.mjs";

const digest=x=>
  createHash("sha256")
    .update(JSON.stringify(x))
    .digest("hex");

const scope=digest([
  "owner",
  "site",
  "test"
]);

const j={
  id:"a".repeat(64),

  job:"job",
  scope,

  location:"bucket",

  revision:digest([
    "job",
    scope,
    1,
    2
  ])
};

const raw=Buffer.from(
  JSON.stringify([
    "coreBuildJobs/job",
    ["map",[]]
  ])+"\n"
);

const guard=async()=>{};

const root={
  ref:{
    path:"coreBuildJobs/job",

    collection:name=>({
      limit:()=>name
    })
  },

  get:k=>({
    scope:{
      owner:"owner",
      project:"site",
      mode:"test"
    },

    status:"completed",

    engine:"website"
  })[k],

  updateTime:{
    seconds:1,
    nanoseconds:2
  },

  data:()=>({})
};

const db={
  doc:()=>root.ref,

  runTransaction:f=>f({
    get:q=>q===root.ref
      ?root
      :{
        docs:[],
        size:0
      }
  })
};

test.beforeEach(t=>{
  const old=process.env.WEBSITE_BACKUP_KEY;

  process.env.WEBSITE_BACKUP_KEY=
    "bc".repeat(32);

  t.after(()=>{
    if(old===undefined)
      delete process.env.WEBSITE_BACKUP_KEY;

    else
      process.env.WEBSITE_BACKUP_KEY=old;
  });
});

test(
  "Backup requires matching revision and successful readback",

  async()=>{
    await assert.rejects(
      snapshot(db,{
        ...j,
        revision:"changed"
      })
    );

    let saved;

    const store={
      s3Target:()=>({
        location:j.location
      }),

      putS3:async(t,id,b)=>{
        saved=b;
      },

      getS3:async()=>saved
    };

    const result=await backup(
      db,
      j,
      guard,
      store
    );

    assert.equal(
      result.status,
      "verified"
    );

    assert.deepEqual(
      open(
        {...j,...result},
        saved
      ),
      raw
    );

    store.getS3=async()=>Buffer.alloc(50);

    await assert.rejects(
      backup(db,j,guard,store)
    );
  }
);

test(
  "Changed scope or damaged encrypted content cannot restore",

  ()=>{
    const b=seal(j,raw);

    assert.throws(()=>
      open({
        ...j,
        scope:"changed",
        manifest:hash(b)
      },b)
    );

    b[15]^=1;

    assert.throws(()=>
      open({
        ...j,
        manifest:hash(b)
      },b)
    );
  }
);

test(
  "Staging checks paths and publishes metadata only at commit",

  async()=>{
    const stage=
      "websiteRecoveryStaging/"+j.id;

    let part;

    let done=false;

    const ref={
      collection:()=>({
        doc:()=>({
          get:async()=>({
            exists:!!part,
            get:()=>part
          }),

          create:async v=>{
            part=v.bytes;
          }
        })
      })
    };

    const target={
      doc:p=>{
        assert.equal(p,stage);

        return ref;
      }
    };

    const read=async()=>({raw});

    await assert.rejects(
      restore(
        target,
        j,
        guard,
        read
      )
    );

    await assert.rejects(
      restore(
        target,
        {...j,stage},
        guard,

        async()=>({
          raw:Buffer.from(
            '["other",["map",[]]]'
          )
        })
      )
    );

    const result=await restore(
      target,
      {...j,stage},
      guard,
      read
    );

    assert.deepEqual(part,raw);

    assert.equal(done,false);

    result.stage({
      create:(r,v)=>{
        assert.equal(
          v.sha256,
          hash(raw)
        );

        done=true;
      }
    });

    assert.ok(done);
  }
);

test(
  "Secondary transfer requires current permission and matching receipt",

  async()=>{
    const bytes=seal(j,raw);

    const manifest=hash(bytes);

    const read=async()=>({bytes});

    const job={
      ...j,
      manifest
    };

    let calls=0;

    const send=async()=>{
      calls++;

      return manifest;
    };

    await assert.rejects(
      replicate(
        db,
        job,

        async()=>{
          throw Error();
        },

        read,
        send
      )
    );

    assert.equal(calls,0);

    await assert.rejects(
      replicate(
        db,
        job,
        guard,
        read,

        async()=>"invalid"
      )
    );

    assert.equal(
      (
        await replicate(
          db,
          job,
          guard,
          read,
          send
        )
      ).status,

      "replicated"
    );
  }
);

test(
  "Shield reports partial feed failures",

  async()=>{
    assert.equal(
      await monitor(
        db,

        async()=>({
          warnings:["unavailable"],
          errors:0
        })
      ),

      "degraded"
    );

    assert.equal(
      await monitor(
        db,

        async()=>({
          warnings:[],
          errors:0
        })
      ),

      "checked"
    );
  }
);
