import {
  registerHooks,
  stripTypeScriptTypes
} from "node:module";

import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";

const roots=[
  "./",
  "../src/lib/"
].map(p=>new URL(p,import.meta.url).href);

const local=url=>
  roots.some(root=>url?.startsWith(root));

const hooks=registerHooks({
  resolve(name,ctx,next){
    if(local(ctx.parentURL)){
      if(name==="server-only"){
        return {
          shortCircuit:true,
          url:"data:text/javascript,export%20%7B%7D"
        };
      }

      if(
        name.startsWith(".")&&
        !/\.[cm]?[jt]s$/.test(name)
      ){
        const url=new URL(
          name+".ts",
          ctx.parentURL
        ).href;

        if(local(url)){
          return {
            shortCircuit:true,
            url
          };
        }
      }
    }

    return next(name,ctx);
  },

  load(url,ctx,next){
    if(!local(url)||!url.endsWith(".ts"))
      return next(url,ctx);

    return {
      shortCircuit:true,
      format:"module",

      source:stripTypeScriptTypes(
        readFileSync(new URL(url),"utf8"),
        {mode:"transform"}
      )
    };
  }
});

import {
  randomBytes,
  randomUUID,
  createHash,
  createCipheriv,
  createDecipheriv
} from "node:crypto";

import {Timestamp} from "firebase-admin/firestore";

export const {database}=await import(
  "../src/lib/store.ts"
);

const {
  gate,
  queue,
  requestId,
  buildId
}=await import("../src/lib/backupPlan.ts");

const {
  scopeKey,
  digest
}=await import("../src/lib/knowledgePrivacy.ts");

const {
  getS3,
  putS3,
  s3Target
}=await import("../src/lib/s3Storage.ts");

export const {
  replicateEncryptedObject
}=await import("../src/lib/databaseReplica.ts");

export const {
  sweepShield
}=await import("../src/lib/shieldIncidents.ts");

hooks.deregister();

export function check(ok){
  if(!ok)
    throw Error("Recovery check failed");
}

export const hash=b=>
  createHash("sha256")
    .update(b)
    .digest("hex");

const key=()=>Buffer.from(
  process.env.WEBSITE_BACKUP_KEY??"",
  "hex"
);

const aad=j=>Buffer.from(
  JSON.stringify([
    "website-v1",
    j.source??j.id,
    j.job,
    j.scope,
    j.location
  ])
);

export function seal(j,data){
  const iv=randomBytes(12);

  const c=createCipheriv(
    "aes-256-gcm",
    key(),
    iv
  );

  c.setAAD(aad(j));

  return Buffer.concat([
    iv,
    c.update(data),
    c.final(),
    c.getAuthTag()
  ]);
}

export function open(j,b){
  check(
    b.length>28&&
    hash(b)===j.manifest
  );

  const d=createDecipheriv(
    "aes-256-gcm",
    key(),
    b.subarray(0,12)
  );

  d.setAAD(aad(j));

  d.setAuthTag(
    b.subarray(-16)
  );

  return Buffer.concat([
    d.update(b.subarray(12,-16)),
    d.final()
  ]);
}

function encode(v){
  if(v instanceof Timestamp){
    return [
      "time",
      v.seconds,
      v.nanoseconds
    ];
  }

  if(Buffer.isBuffer(v))
    return ["bytes",v.toString("base64")];

  if(Array.isArray(v))
    return ["array",v.map(encode)];

  if(v&&typeof v==="object"){
    check(
      Object.getPrototypeOf(v)===
        Object.prototype
    );

    return [
      "map",

      Object.entries(v).map(
        ([k,x])=>[k,encode(x)]
      )
    ];
  }

  check(
    v===null||
    typeof v==="string"||
    typeof v==="boolean"||
    (
      Number.isFinite(v)&&
      (
        !Number.isInteger(v)||
        Number.isSafeInteger(v)
      )
    )
  );

  return v;
}

export async function snapshot(db,j){
  return db.runTransaction(async tx=>{
    const ref=db.doc(
      "coreBuildJobs/"+j.job
    );

    const root=await tx.get(ref);

    check(
      root.get("engine")==="website"&&
      root.get("status")==="completed"&&

      scopeKey(
        root.get("scope")
      )===j.scope&&

      digest([
        j.job,
        j.scope,
        root.updateTime.seconds,
        root.updateTime.nanoseconds
      ])===j.revision
    );

    const rows=[];

    let size=0;

    function add(doc){
      const line=JSON.stringify([
        doc.ref.path,
        encode(doc.data())
      ])+"\n";

      size+=Buffer.byteLength(line);

      check(
        size<=15*1024*1024&&
        rows.length<2000
      );

      rows.push(line);
    }

    add(root);

    async function scan(parent,name){
      let cursor;

      do{
        const q=parent
          .collection(name)
          .limit(20);

        const page=await tx.get(
          cursor
            ?q.startAfter(cursor)
            :q
        );

        for(const doc of page.docs){
          add(doc);

          if(name==="artifacts"){
            for(const child of [
              "files",
              "chunks",
              "attempts"
            ]){
              await scan(doc.ref,child);
            }
          }
        }

        cursor=page.size===20
          ?page.docs.at(-1)
          :null;

      }while(cursor);
    }

    await scan(ref,"tasks");

    await scan(ref,"artifacts");

    return Buffer.from(
      rows.join("")
    );

  },{readOnly:true});
}

export async function backup(
  db,
  j,
  guard,
  store={putS3,getS3,s3Target}
){
  const raw=await snapshot(db,j);

  const bytes=seal(j,raw);

  const manifest=hash(bytes);

  await guard();

  const target=store.s3Target();

  check(
    target.location===j.location
  );

  await store.putS3(
    target,
    manifest,
    bytes
  );

  const copy=await store.getS3(
    target,
    manifest
  );

  check(
    open(
      {...j,manifest},
      copy
    ).equals(raw)
  );

  return {
    status:"verified",
    manifest,
    bytes:bytes.length
  };
}

export async function download(j){
  const target=s3Target();

  check(
    target.location===j.location
  );

  const bytes=await getS3(
    target,
    j.manifest
  );

  return {
    bytes,
    raw:open(j,bytes)
  };
}

export async function execute(db,action,work){
  const uid=process.env.STOCKAI_OWNER_UID;

  check(uid);

  const q=db.collection(queue)
    .where("uid","==",uid)
    .where("action","==",action);

  const stale=await q
    .where("status","==","running")
    .where("until","<=",Date.now())
    .limit(1)
    .get();

  const page=stale.empty
    ?await q
      .where("status","==","queued")
      .orderBy("at")
      .limit(1)
      .get()
    :stale;

  if(page.empty)
    return "idle";

  const {ref,id}=page.docs[0];

  const lease=randomUUID();

  const j=await db.runTransaction(async tx=>{
    const doc=await tx.get(ref);

    const v=doc.data();

    if(
      !v||
      v.uid!==uid||
      v.action!==action||
      !(
        v.status==="queued"||
        (
          v.status==="running"&&
          v.until<=Date.now()
        )
      )
    )return null;

    tx.update(ref,{
      status:"running",
      lease,
      until:Date.now()+600000,
      attempts:v.attempts+1
    });

    return {
      ...v,
      id
    };
  });

  if(!j)
    return "busy";

  async function guard(commit){
    return db.runTransaction(async tx=>{
      const row=await tx.get(ref);

      check(
        row.get("lease")===lease&&
        row.get("until")>Date.now()&&
        row.get("status")==="running"
      );

      const t=await gate(
        db,
        tx,
        uid,
        action==="replicate"
      );

      check(
        t.version===j.version&&
        t.location===j.location&&
        t.keyId===j.keyId
      );

      if(action!=="backup"){
        check(
          requestId(j.source)&&
          requestId(j.manifest)
        );

        const b=await tx.get(
          db.collection(queue).doc(j.source)
        );

        check(
          b.get("status")==="verified"&&
          b.get("action")==="backup"&&

          [
            "uid",
            "job",
            "manifest",
            "scope",
            "location",
            "keyId"
          ].every(k=>b.get(k)===j[k])
        );

      }else{
        check(!j.source);
      }

      if(commit)
        commit(tx);
    });
  }

  try{
    check(
      j.schema===1&&
      buildId(j.job)&&
      requestId(id)&&
      requestId(j.scope)&&
      j.attempts<3
    );

    await guard();

    const {
      stage,
      ...result
    }=await work(db,j,guard);

    await guard(tx=>{
      stage?.(tx);

      tx.update(ref,{
        ...result,
        finished:Date.now(),
        until:0,
        lease:null
      });
    });

    return result.status;

  }catch{
    await db.runTransaction(async tx=>{
      if(
        (await tx.get(ref))
          .get("lease")===lease
      ){
        tx.update(ref,{
          status:"failed",
          finished:Date.now(),
          lease:null,
          until:0
        });
      }
    });

    return "failed";
  }
}

export async function main(url,run){
  if(
    !process.argv[1]||
    pathToFileURL(process.argv[1]).href!==url
  )return;

  const db=database();

  try{
    const status=await run(db);

    console.log(status);

    if(
      status==="failed"||
      status==="degraded"
    ){
      process.exitCode=1;
    }

  }catch{
    console.error(
      "Worker unavailable. Check access and indexes."
    );

    process.exitCode=1;

  }finally{
    await db.terminate();
  }
}

await main(
  import.meta.url,
  db=>execute(db,"backup",backup)
);
